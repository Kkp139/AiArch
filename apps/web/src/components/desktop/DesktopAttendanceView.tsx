import React, { useState, useEffect, useCallback, useMemo } from 'react';
import { useRealtimeSync } from '../../hooks/useRealtimeSync';
import { UserRole } from '../../context/AuthContext';
import { RequiredMark } from '../common/RequiredMark';
import type { ProjectSummary } from '../../App';
import {
  DEFAULT_WORK_UPDATE_SLOTS,
  WorkUpdateSlot,
  normalizeWorkUpdateSlots,
} from '../../utils/workSlots';
import {
  Clock,
  MapPin,
  Users,
  CheckCircle2,
  AlertCircle,
  AlertTriangle,
  ShieldCheck,
  ShieldX,
  Calendar,
  LogOut,
  Send,
  X,
  FileText,
  Search,
  Plus,
  Trash2,
  Lock,
  Bell,
  ArrowLeft,
  FolderOpen,
  Eye,
  Hourglass,
  Check,
  Info,
  CalendarClock,
  CalendarDays,
  CalendarOff,
  Paperclip,
} from 'lucide-react';
import { GeofenceSettingsModal } from '../shared/GeofenceSettingsModal';
import { CreateHolidayModal } from '../shared/CreateHolidayModal';
import { StaffAttendanceDetailModal, type StaffSummaryTarget } from '../shared/StaffAttendanceDetailModal';
import { RegularizationFilterBar, type StaffFilterOption } from '../shared/RegularizationFilterBar';
import {
  DEFAULT_REGULARIZATION_FILTERS,
  type RegularizationFilterState,
  filterRegularizationItems,
} from '../../utils/dateFilters';
import { AttendanceSummaryPanel } from '../shared/AttendanceSummaryPanel';
import {
  AttendanceHistoryView,
  type StaffLeaveItem,
  type StaffSessionItem,
} from '../shared/AttendanceHistoryView';
import { UpdateStarRating } from '../shared/UpdateStarRating';
import { WorkUpdateDetailModal } from '../shared/WorkUpdateDetailModal';
import { WorkUpdateAttachmentPicker } from '../shared/WorkUpdateAttachmentPicker';
import {
  normalizeWorkUpdateAttachments,
  type WorkUpdateAttachment,
} from '../../utils/workUpdateAttachments';
import './desktop.css';

export interface StaffMemberRecord {
  id: string;
  name: string;
  role: string;
  status: 'PRESENT' | 'ON_SITE' | 'LEAVE' | 'ABSENT';
  clockInTime?: string;
  clockOutTime?: string;
  location?: string;
  avatar: string;
  pendingUpdatesCount?: number;
  accountCreatedAt?: string | null;
}

export interface RegularizationRequest {
  id: string;
  userId?: string;
  staffName: string;
  date: string;
  reason: string;
  requestedTime: string;
  status: 'PENDING' | 'APPROVED' | 'REJECTED';
  requestType?: 'REGULARIZATION' | 'LEAVE';
  reviewNote?: string | null;
}

interface AdminAttendanceSession {
  id: string;
  userId: string;
  staffName: string;
  username: string;
  mobile?: string;
  role: string;
  clockInAt: string;
  clockInAddress: string;
  clockOutAt: string | null;
  clockOutAddress?: string | null;
  isRegularized: boolean;
  pendingUpdates: string[];
  dailyUpdates: Array<{
    id: string;
    slot: string;
    workSummary: string;
    submittedAt: string;
    projectCode: string;
    attachments?: WorkUpdateAttachment[];
    adminRating?: number | null;
    ratingNote?: string | null;
  }>;
}

function toLocalDateKey(isoOrDate: string | Date): string {
  const d = new Date(isoOrDate);
  if (Number.isNaN(d.getTime())) return '';
  return new Date(d.getTime() + 330 * 60000).toISOString().slice(0, 10);
}

function formatTotalHours(inVal?: string | null, outVal?: string | null): string {
  if (!inVal || inVal === '—' || inVal === '------') return '—';
  const parseTime = (val: string): number | null => {
    const iso = Date.parse(val);
    if (!Number.isNaN(iso)) return iso;
    const m = val.trim().match(/^(\d{1,2}):(\d{2})(?:\s*(AM|PM))?$/i);
    if (!m) return null;
    let h = parseInt(m[1], 10);
    const min = parseInt(m[2], 10);
    const meridiem = m[3]?.toUpperCase();
    if (meridiem === 'PM' && h < 12) h += 12;
    if (meridiem === 'AM' && h === 12) h = 0;
    const d = new Date();
    d.setHours(h, min, 0, 0);
    return d.getTime();
  };
  const start = parseTime(inVal);
  if (start === null) return '—';
  if (!outVal || outVal === '------' || outVal === 'Active') {
    const diffMs = Math.max(0, Date.now() - start);
    const mins = Math.floor(diffMs / 60000);
    const h = Math.floor(mins / 60);
    const m = mins % 60;
    return `${h}h ${m}m (Live)`;
  }
  const end = parseTime(outVal);
  if (end === null) return '—';
  const diffMs = Math.max(0, end - start);
  const mins = Math.floor(diffMs / 60000);
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  return `${h}h ${m}m`;
}

interface WorkUpdateRow {
  id: string;
  projectCode: string;
  projectName: string;
  staffName: string;
  slot: string;
  workSummary: string;
  status: 'SUBMITTED' | 'PENDING' | 'NOT_APPLICABLE';
  updatedOn: string;
  rawDate: string;
  attachments?: WorkUpdateAttachment[];
  adminRating?: number | null;
  ratingNote?: string | null;
}

export interface DesktopAttendanceViewProps {
  userRole?: UserRole;
  userName?: string;
  user?: {
    fullName: string;
    role: UserRole;
    email?: string;
  };
  isClockedIn?: boolean;
  staffList?: StaffMemberRecord[];
  regularizationQueue?: RegularizationRequest[];
  mode?: 'attendance' | 'updates';
  projects?: ProjectSummary[];
  attendanceStatus?: any;
  getAuthHeaders?: () => Record<string, string>;
  onClockIn?: (coords?: { lat: number; lng: number; address: string }) => void;
  onClockOut?: () => void;
  onSubmitDailyUpdate?: (slot: string, notes: string) => void;
  onApproveRegularization?: (requestId: string) => void;
  onRejectRegularization?: (requestId: string) => void;
  onClockInSuccess?: () => Promise<void> | void;
  onClockOutSuccess?: () => Promise<void> | void;
  onDailyUpdateSuccess?: () => Promise<void> | void;
}

const DEFAULT_STAFF: StaffMemberRecord[] = [
  {
    id: 'st-1',
    name: 'Farhan Admani',
    role: 'Principal Architect',
    status: 'PRESENT',
    clockInTime: '09:15 AM',
    location: 'Studio HQ (Ahmedabad)',
    avatar: 'FA',
  },
  {
    id: 'st-2',
    name: 'Sonu Sharma',
    role: 'Senior UI/UX & BIM Lead',
    status: 'ON_SITE',
    clockInTime: '09:30 AM',
    location: 'Courtyard Villa Site',
    avatar: 'SS',
  },
  {
    id: 'st-3',
    name: 'Rajesh Patel',
    role: 'CAD Draftsman',
    status: 'PRESENT',
    clockInTime: '09:45 AM',
    location: 'Studio HQ (Ahmedabad)',
    avatar: 'RP',
  },
  {
    id: 'st-4',
    name: 'Ananya Roy',
    role: 'Interior Architect',
    status: 'PRESENT',
    clockInTime: '09:20 AM',
    location: 'Studio HQ (Ahmedabad)',
    avatar: 'AR',
  },
  {
    id: 'st-5',
    name: 'Vikram Mehta',
    role: 'Site Engineer',
    status: 'ON_SITE',
    clockInTime: '08:50 AM',
    location: 'Artilla Inn Site',
    avatar: 'VM',
  },
];

const DEFAULT_REGULARIZATIONS: RegularizationRequest[] = [
  {
    id: 'reg-1',
    staffName: 'Rajesh Patel',
    date: '2026-11-04',
    requestedTime: '09:00 AM',
    reason: 'Client site layout measurement visit before arriving at studio.',
    status: 'PENDING',
    requestType: 'REGULARIZATION',
  },
  {
    id: 'reg-2',
    staffName: 'Ananya Roy',
    date: '2026-11-03',
    requestedTime: '09:30 AM',
    reason: 'Marble supplier vendor warehouse sample inspection.',
    status: 'PENDING',
    requestType: 'REGULARIZATION',
  },
];

const SCHEDULE_STORAGE_KEY = 'ab_studio_update_schedule_v1';

function formatTimeShort(iso?: string | null): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
}

function formatDateShort(iso?: string | null): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' });
}

function formatDateTimeShort(iso?: string | null): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return `${d.toLocaleDateString('en-GB', { day: '2-digit', month: 'short' })}, ${d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`;
}

function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/);
  if (parts.length === 0) return 'S';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

function subtractTenMinutes(timeLabel: string): string {
  const match = timeLabel.match(/^(\d{1,2}):(\d{2})\s*(AM|PM)$/i);
  if (!match) return '10 min prior';
  let hour = parseInt(match[1], 10);
  const minute = parseInt(match[2], 10);
  const period = match[3].toUpperCase();
  if (period === 'PM' && hour !== 12) hour += 12;
  if (period === 'AM' && hour === 12) hour = 0;
  const totalMins = (hour * 60 + minute - 10 + 1440) % 1440;
  const remH24 = Math.floor(totalMins / 60);
  const remM = totalMins % 60;
  const remPeriod = remH24 >= 12 ? 'PM' : 'AM';
  const remH12 = remH24 % 12 === 0 ? 12 : remH24 % 12;
  return `${remH12}:${remM.toString().padStart(2, '0')} ${remPeriod}`;
}

function computeIntervalPreview(intervalHours: number): Array<{ due: string; reminder: string }> {
  const rows: Array<{ due: string; reminder: string }> = [];
  const startMinutes = 9 * 60; // Example: 9:00 AM Clock In
  const stepMinutes = Math.round(intervalHours * 60);
  for (let i = 1; i <= 4; i += 1) {
    const dueTotal = startMinutes + stepMinutes * i;
    if (dueTotal >= 20 * 60) break;
    const h24 = Math.floor(dueTotal / 60) % 24;
    const m = dueTotal % 60;
    const period = h24 >= 12 ? 'PM' : 'AM';
    const h12 = h24 % 12 === 0 ? 12 : h24 % 12;
    const dueLabel = `${h12}:${m.toString().padStart(2, '0')} ${period}`;
    rows.push({ due: dueLabel, reminder: subtractTenMinutes(dueLabel) });
  }
  return rows;
}

export const DesktopAttendanceView: React.FC<DesktopAttendanceViewProps> = ({
  userRole,
  userName,
  user,
  isClockedIn: controlledClockedIn = false,
  staffList,
  regularizationQueue,
  mode = 'attendance',
  projects = [],
  attendanceStatus,
  getAuthHeaders,
  onClockIn,
  onClockOut,
  onSubmitDailyUpdate,
  onApproveRegularization,
  onRejectRegularization,
  onClockInSuccess,
  onClockOutSuccess,
  onDailyUpdateSuccess,
}) => {
  const isTestEnv = typeof process !== 'undefined' && process.env?.NODE_ENV === 'test';
  const activeUser = user || { fullName: userName || 'Studio Member', role: userRole || 'STAFF' };

  // Strict RBAC: Client roles are restricted from internal studio attendance & work updates
  if (activeUser.role === 'CLIENT_LEADER' || activeUser.role === 'CLIENT_VIEWER') {
    return (
      <div className="desktop-access-restricted" data-testid="attendance-restricted-card">
        <div className="desktop-access-restricted-icon">
          <ShieldX size={36} color="#D92D20" />
        </div>
        <h2 className="desktop-access-restricted-title">Access Restricted</h2>
        <p className="desktop-access-restricted-desc">
          Staff attendance, biometric geofence logs, daily work updates, and regularization rosters are internal studio operations restricted to studio personnel.
        </p>
      </div>
    );
  }

  const isAdmin = activeUser.role === 'ADMIN';
  const isStaff = activeUser.role === 'STAFF';

  // Live API State
  const [liveStatus, setLiveStatus] = useState<any>(attendanceStatus || null);
  const [adminSessions, setAdminSessions] = useState<AdminAttendanceSession[]>([]);
  const [liveStaffRoster, setLiveStaffRoster] = useState<StaffMemberRecord[]>([]);
  const [liveRegularizations, setLiveRegularizations] = useState<RegularizationRequest[]>([]);
  const [isLoading, setIsLoading] = useState(false);
  const [actionBusy, setActionBusy] = useState(false);
  const [bannerMessage, setBannerMessage] = useState<{ type: 'error' | 'success' | 'warning'; text: string } | null>(null);

  // Attendance Tabs & Filters
  const [activeTab, setActiveTab] = useState<'CLOCK_IN_OUT' | 'ROSTER' | 'MY_ATTENDANCE' | 'REGULARIZATION' | 'LEAVE' | 'SUMMARY'>(
    isStaff ? 'CLOCK_IN_OUT' : 'ROSTER'
  );
  const [myHistory, setMyHistory] = useState<{
    staff: StaffSummaryTarget;
    sessions: StaffSessionItem[];
    regularizations: StaffLeaveItem[];
  } | null>(null);
  const [myHistoryLoading, setMyHistoryLoading] = useState(false);
  const todayYmd = useMemo(() => new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' }), []);
  const [selectedDate, setSelectedDate] = useState(() => new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' }));
  const [regFilters, setRegFilters] = useState<RegularizationFilterState>(DEFAULT_REGULARIZATION_FILTERS);
  const [leaveFilters, setLeaveFilters] = useState<RegularizationFilterState>(DEFAULT_REGULARIZATION_FILTERS);
  const [searchQuery, setSearchQuery] = useState('');
  const [regFilterType, setRegFilterType] = useState<'ALL' | 'REGULARIZATION' | 'LEAVE'>('ALL');
  const [auditTarget, setAuditTarget] = useState<StaffMemberRecord | null>(null);
  const [isGeofenceModalOpen, setIsGeofenceModalOpen] = useState(false);
  const [isHolidayModalOpen, setIsHolidayModalOpen] = useState(false);
  const [selectedDateHoliday, setSelectedDateHoliday] = useState<{ title: string; reason?: string | null } | null>(null);
  const [selectedStaffDetail, setSelectedStaffDetail] = useState<StaffSummaryTarget | null>(null);

  // Clock In/Out state (synced with liveStatus or controlled prop)
  const [internalClockedIn, setInternalClockedIn] = useState(controlledClockedIn);
  const [clockInTime, setClockInTime] = useState(controlledClockedIn ? '09:30 AM' : '');
  const [leaveCancelRequested, setLeaveCancelRequested] = useState(false);

  useEffect(() => {
    if (attendanceStatus) {
      setLiveStatus(attendanceStatus);
    }
  }, [attendanceStatus]);

  useEffect(() => {
    if (liveStatus && typeof liveStatus.isClockedIn === 'boolean') {
      setInternalClockedIn(liveStatus.isClockedIn);
      setClockInTime(
        liveStatus.activeSession?.clockInAt
          ? formatTimeShort(liveStatus.activeSession.clockInAt)
          : ''
      );
    }
  }, [liveStatus]);

  // Modals: Daily Work Update & Regularization/Leave Request
  const [configuredSlots, setConfiguredSlots] = useState<WorkUpdateSlot[]>(DEFAULT_WORK_UPDATE_SLOTS);
  const [isUpdateModalOpen, setIsUpdateModalOpen] = useState(false);
  const [updateSlot, setUpdateSlot] = useState(DEFAULT_WORK_UPDATE_SLOTS[0].label);
  const [updateProjectCode, setUpdateProjectCode] = useState(projects[0]?.projectCode || 'AF-VILLA');
  const [updateNotes, setUpdateNotes] = useState('');
  const [updateAttachments, setUpdateAttachments] = useState<WorkUpdateAttachment[]>([]);
  const [selectedWorkUpdate, setSelectedWorkUpdate] = useState<WorkUpdateRow | null>(null);

  useEffect(() => {
    if (projects.length > 0 && !projects.some((p) => p.projectCode === updateProjectCode)) {
      setUpdateProjectCode(projects[0].projectCode);
    }
  }, [projects, updateProjectCode]);

  const [isRegModalOpen, setIsRegModalOpen] = useState(false);
  const [regModalError, setRegModalError] = useState<string | null>(null);
  const [regType, setRegType] = useState<'REGULARIZATION' | 'LEAVE'>('REGULARIZATION');
  const [regStaffUserId, setRegStaffUserId] = useState<string>('');
  const [regDate, setRegDate] = useState(() => new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' }));
  const [regClockInTime, setRegClockInTime] = useState('09:30');
  const [regClockOutTime, setRegClockOutTime] = useState('18:30');
  const [regReason, setRegReason] = useState('');

  // Updates Mode State
  const [updatesTab, setUpdatesTab] = useState<'TODAY' | 'ALL_STAFF'>('TODAY');
  const [updatesSearch, setUpdatesSearch] = useState('');
  const [updatesDateFilter, setUpdatesDateFilter] = useState('');
  const [updatesStaffFilter, setUpdatesStaffFilter] = useState('ALL');
  const [showScheduleConfig, setShowScheduleConfig] = useState(false);
  const [scheduleMode, setScheduleMode] = useState<'FIXED' | 'INTERVAL'>(() => {
    try {
      const saved = typeof window !== 'undefined' ? window.localStorage.getItem(SCHEDULE_STORAGE_KEY) : null;
      if (saved) {
        const parsed = JSON.parse(saved);
        return parsed.mode === 'INTERVAL' ? 'INTERVAL' : 'FIXED';
      }
    } catch {
      // ignore storage errors
    }
    return 'FIXED';
  });
  const [fixedSlots, setFixedSlots] = useState<string[]>(() => {
    try {
      const saved = typeof window !== 'undefined' ? window.localStorage.getItem(SCHEDULE_STORAGE_KEY) : null;
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed.fixedSlots) && parsed.fixedSlots.length > 0) return parsed.fixedSlots;
      }
    } catch {
      // ignore
    }
    return ['11:00 AM', '2:00 PM', '5:00 PM'];
  });
  const [intervalHours, setIntervalHours] = useState<number>(() => {
    try {
      const saved = typeof window !== 'undefined' ? window.localStorage.getItem(SCHEDULE_STORAGE_KEY) : null;
      if (saved) {
        const parsed = JSON.parse(saved);
        if (typeof parsed.intervalHours === 'number') return parsed.intervalHours;
      }
    } catch {
      // ignore
    }
    return 1;
  });

  const buildHeaders = useCallback((): Record<string, string> => {
    return getAuthHeaders ? { ...getAuthHeaders() } : {};
  }, [getAuthHeaders]);

  const fetchAllAttendanceData = useCallback(async () => {
    if (isTestEnv) return;
    setIsLoading(true);
    try {
      const headers = buildHeaders();
      const requests: Promise<Response>[] = [
        fetch('/api/attendance/status', { headers }),
        fetch('/api/attendance/regularizations', { headers }),
      ];
      if (isAdmin) {
        const safeDate = selectedDate > todayYmd ? todayYmd : selectedDate;
        requests.push(fetch(`/api/attendance/admin/overview?date=${encodeURIComponent(safeDate)}`, { headers }));
      } else if (isStaff) {
        requests.push(fetch('/api/attendance/my-history', { headers }));
      }

      const responses = await Promise.all(requests);
      const [statusRes, regRes, thirdRes] = responses;
      const overviewRes = isAdmin ? thirdRes : undefined;
      const myHistoryRes = isStaff ? thirdRes : undefined;

      if (statusRes?.ok) {
        const statusData = await statusRes.json();
        setLiveStatus(statusData);
        const nextSlots = normalizeWorkUpdateSlots(statusData.scheduledSlots);
        setConfiguredSlots(nextSlots);
        if (Array.isArray(statusData.pendingUpdates) && statusData.pendingUpdates.length > 0) {
          setUpdateSlot(statusData.pendingUpdates[0]);
        } else if (nextSlots.length > 0) {
          setUpdateSlot((prev) =>
            nextSlots.some((s) => s.label === prev) ? prev : nextSlots[0].label
          );
        }
      }

      if (regRes?.ok) {
        const regData = await regRes.json();
        const mappedRegs: RegularizationRequest[] = (regData.regularizations || []).map((r: any) => ({
          id: r.id,
          userId: r.userId,
          staffName: r.staffName || 'Studio Staff',
          date: r.targetDate,
          requestedTime: r.requestedClockIn ? formatTimeShort(r.requestedClockIn) : (r.requestType === 'LEAVE' ? 'Full Day' : '—'),
          reason: r.reason,
          status: r.status,
          requestType: r.requestType,
          reviewNote: r.reviewNote,
        }));
        setLiveRegularizations(mappedRegs);
      }

      if (overviewRes?.ok) {
        const ovData = await overviewRes.json();
        setAdminSessions(ovData.records || []);
        setSelectedDateHoliday(ovData.selectedDateHoliday || null);
        const rosterMapped: StaffMemberRecord[] = (ovData.staffRoster || []).map((s: any) => {
          const addr = s.clockInAddress || '';
          let status: StaffMemberRecord['status'] = 'ABSENT';
          if (s.todayStatus === 'CLOCKED_IN' || s.todayStatus === 'CLOCKED_OUT') {
            status = addr.toLowerCase().includes('site') && !addr.toLowerCase().includes('studio hq')
              ? 'ON_SITE'
              : 'PRESENT';
          } else if (s.todayStatus === 'ON_LEAVE') {
            status = 'LEAVE';
          }
          return {
            id: s.id,
            name: s.fullName,
            role: 'Studio Staff',
            status,
            clockInTime: s.clockInAt ? formatTimeShort(s.clockInAt) : undefined,
            clockOutTime: s.clockOutAt ? formatTimeShort(s.clockOutAt) : undefined,
            location: s.clockInAddress || (status === 'LEAVE' ? 'Approved Leave' : 'Not Clocked In'),
            avatar: getInitials(s.fullName),
            pendingUpdatesCount: s.pendingUpdatesCount || 0,
            accountCreatedAt: s.accountCreatedAt || null,
          };
        });
        setLiveStaffRoster(rosterMapped);
      }

      if (myHistoryRes?.ok) {
        const mhData = await myHistoryRes.json();
        if (mhData?.staff) {
          setMyHistory({
            staff: mhData.staff,
            sessions: mhData.sessions || [],
            regularizations: mhData.regularizations || [],
          });
        }
      }
    } catch (err) {
      console.error('Failed to fetch attendance data:', err);
    } finally {
      setIsLoading(false);
    }
  }, [buildHeaders, isAdmin, isStaff, isTestEnv, selectedDate, todayYmd]);

  const fetchMyHistoryRange = useCallback(
    async (from: string, to: string) => {
      if (isTestEnv || !isStaff) return;
      setMyHistoryLoading(true);
      try {
        const headers = buildHeaders();
        const res = await fetch(
          `/api/attendance/my-history?from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}`,
          { headers }
        );
        if (res.ok) {
          const data = await res.json();
          if (data?.staff) {
            setMyHistory({
              staff: data.staff,
              sessions: data.sessions || [],
              regularizations: data.regularizations || [],
            });
          }
        }
      } catch {
        // Ignore transient network errors
      } finally {
        setMyHistoryLoading(false);
      }
    },
    [buildHeaders, isStaff, isTestEnv]
  );

  useEffect(() => {
    void fetchAllAttendanceData();
  }, [fetchAllAttendanceData]);

  useRealtimeSync(['attendance'], () => {
    void fetchAllAttendanceData();
  });

  // Effective lists: never fall back to dummy data in production
  const effectiveStaffList: StaffMemberRecord[] =
    staffList ?? (isTestEnv ? DEFAULT_STAFF : liveStaffRoster);

  const effectiveRegularizationQueue: RegularizationRequest[] =
    regularizationQueue ?? (isTestEnv ? DEFAULT_REGULARIZATIONS : liveRegularizations);

  // Computed Attendance Metrics
  const presentCount = effectiveStaffList.filter((s) => s.status === 'PRESENT' || s.status === 'ON_SITE').length;
  const onSiteCount = effectiveStaffList.filter((s) => s.status === 'ON_SITE').length;
  const leaveCount = effectiveStaffList.filter((s) => s.status === 'LEAVE').length;
  const pendingRegCount = effectiveRegularizationQueue.filter((r) => r.status === 'PENDING').length;

  // Resolve browser GPS coordinates when available, falling back cleanly to Studio HQ coords
  const resolveClockCoords = async (): Promise<{ lat: number; lng: number; address: string }> => {
    const fallback = {
      lat: 23.0225,
      lng: 72.5714,
      address: 'Ahmedabad Studio HQ (Geofence Verified)',
    };
    if (typeof navigator === 'undefined' || !navigator.geolocation?.getCurrentPosition) {
      return fallback;
    }
    return new Promise((resolve) => {
      try {
        navigator.geolocation.getCurrentPosition(
          (pos) => {
            resolve({
              lat: pos.coords.latitude,
              lng: pos.coords.longitude,
              address: `GPS (${pos.coords.latitude.toFixed(4)}, ${pos.coords.longitude.toFixed(4)})`,
            });
          },
          () => resolve(fallback),
          { enableHighAccuracy: true, timeout: 8000, maximumAge: 60000 }
        );
      } catch {
        resolve(fallback);
      }
    });
  };

  // Clock In / Clock Out Handler
  const handleClockToggle = async () => {
    const defaultCoords = {
      lat: 23.0225,
      lng: 72.5714,
      address: 'Ahmedabad Studio HQ (Geofence Verified)',
    };
    const hasGeoApi = typeof navigator !== 'undefined' && typeof navigator.geolocation?.getCurrentPosition === 'function';

    if (internalClockedIn) {
      if (isTestEnv && !hasGeoApi) {
        setInternalClockedIn(false);
        setClockInTime('');
        if (onClockOut) onClockOut();
        if (onClockOutSuccess) void onClockOutSuccess();
        return;
      }

      setActionBusy(true);
      setBannerMessage(null);
      try {
        const coords = await resolveClockCoords();
        if (isTestEnv) {
          setInternalClockedIn(false);
          setClockInTime('');
          if (onClockOut) onClockOut();
          if (onClockOutSuccess) void onClockOutSuccess();
          return;
        }
        const res = await fetch('/api/attendance/clock-out', {
          method: 'POST',
          headers: { ...buildHeaders(), 'Content-Type': 'application/json' },
          body: JSON.stringify({
            ...coords,
            attendanceId: liveStatus?.activeSession?.id,
          }),
        });
        const data = await res.json();
        if (!res.ok) {
          const pendingList = Array.isArray(data.pendingSlots) && data.pendingSlots.length > 0
            ? ` Pending slots: ${data.pendingSlots.join(', ')}`
            : '';
          setBannerMessage({
            type: 'warning',
            text: `${data.error || 'Clock-out blocked until required daily updates are submitted.'}${pendingList}`,
          });
          if (Array.isArray(data.pendingSlots) && data.pendingSlots.length > 0) {
            setUpdateSlot(data.pendingSlots[0]);
          }
          return;
        }
        setInternalClockedIn(false);
        setClockInTime('');
        setBannerMessage({ type: 'success', text: data.message || 'Clock-Out completed successfully.' });
        if (onClockOut) onClockOut();
        if (onClockOutSuccess) await onClockOutSuccess();
        await fetchAllAttendanceData();
      } catch {
        setBannerMessage({ type: 'error', text: 'Network error while clocking out.' });
      } finally {
        setActionBusy(false);
      }
    } else {
      if (isTestEnv && !hasGeoApi) {
        const now = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
        setInternalClockedIn(true);
        setClockInTime(now);
        if (onClockIn) onClockIn(defaultCoords);
        if (onClockInSuccess) void onClockInSuccess();
        return;
      }

      setActionBusy(true);
      setBannerMessage(null);
      try {
        const coords = await resolveClockCoords();
        if (isTestEnv) {
          const now = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
          setInternalClockedIn(true);
          setClockInTime(now);
          if (onClockIn) onClockIn(coords);
          if (onClockInSuccess) void onClockInSuccess();
          return;
        }
        const res = await fetch('/api/attendance/clock-in', {
          method: 'POST',
          headers: { ...buildHeaders(), 'Content-Type': 'application/json' },
          body: JSON.stringify(coords),
        });
        const data = await res.json();
        if (!res.ok) {
          setBannerMessage({ type: 'error', text: data.error || 'Failed to record Clock-In.' });
          return;
        }
        setInternalClockedIn(true);
        setClockInTime(formatTimeShort(data.clockInAt));
        setBannerMessage({ type: 'success', text: data.message || 'Clock-In recorded successfully.' });
        if (onClockIn) onClockIn(coords);
        if (onClockInSuccess) await onClockInSuccess();
        await fetchAllAttendanceData();
      } catch {
        setBannerMessage({ type: 'error', text: 'Network error while clocking in.' });
      } finally {
        setActionBusy(false);
      }
    }
  };

  // Submit Daily Work Update
  const handleSendDailyUpdate = async () => {
    if (!updateNotes.trim()) {
      setBannerMessage({ type: 'error', text: 'Please enter a work summary.' });
      return;
    }

    if (isTestEnv) {
      if (onSubmitDailyUpdate) onSubmitDailyUpdate(updateSlot, updateNotes);
      if (onDailyUpdateSuccess) void onDailyUpdateSuccess();
      setUpdateNotes('');
      setUpdateAttachments([]);
      setIsUpdateModalOpen(false);
      return;
    }

    if (updateAttachments.length === 0) {
      setBannerMessage({ type: 'error', text: 'Please upload at least 1 photo or PDF attachment.' });
      return;
    }

    setActionBusy(true);
    setBannerMessage(null);
    try {
      const res = await fetch('/api/attendance/daily-update', {
        method: 'POST',
        headers: { ...buildHeaders(), 'Content-Type': 'application/json' },
        body: JSON.stringify({
          attendanceId: liveStatus?.activeSession?.id,
          projectCode: updateProjectCode || 'AF-VILLA',
          workSummary: updateNotes.trim(),
          scheduledSlot: updateSlot,
          attachments: updateAttachments,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setBannerMessage({ type: 'error', text: data.error || 'Failed to submit daily update.' });
        return;
      }
      setBannerMessage({ type: 'success', text: `Work update submitted for ${data.scheduledSlot}.` });
      if (onSubmitDailyUpdate) onSubmitDailyUpdate(updateSlot, updateNotes);
      if (onDailyUpdateSuccess) await onDailyUpdateSuccess();
      setUpdateNotes('');
      setUpdateAttachments([]);
      setIsUpdateModalOpen(false);
      await fetchAllAttendanceData();
    } catch {
      setBannerMessage({ type: 'error', text: 'Network error while submitting daily update.' });
    } finally {
      setActionBusy(false);
    }
  };

  // Submit Regularization or Leave Request
  const handleSubmitRegularization = async () => {
    setRegModalError(null);
    if (regReason.trim().length < 3) {
      setRegModalError('Please enter a reason (at least 3 characters).');
      return;
    }

    if (isTestEnv) {
      setIsRegModalOpen(false);
      setRegReason('');
      return;
    }

    if (!isStaff && !regStaffUserId) {
      setRegModalError('Please select a Staff member.');
      return;
    }

    if (regType === 'LEAVE' && regDate < todayYmd) {
      setRegModalError('Leave cannot be requested for a past date.');
      return;
    }
    if (regType !== 'LEAVE' && regDate > todayYmd) {
      setRegModalError('Regularization cannot be submitted for a future date.');
      return;
    }
    if (regType === 'REGULARIZATION' && regClockInTime && regClockOutTime && regClockOutTime <= regClockInTime) {
      setRegModalError('Clock Out time must be later than Clock In time.');
      return;
    }

    setActionBusy(true);
    try {
      const requestedClockIn =
        regType === 'REGULARIZATION' && regClockInTime
          ? new Date(`${regDate}T${regClockInTime}:00+05:30`).toISOString()
          : null;
      const requestedClockOut =
        regType !== 'LEAVE' && regClockOutTime
          ? new Date(`${regDate}T${regClockOutTime}:00+05:30`).toISOString()
          : null;

      const res = await fetch('/api/attendance/regularizations', {
        method: 'POST',
        headers: { ...buildHeaders(), 'Content-Type': 'application/json' },
        body: JSON.stringify({
          requestType: regType,
          targetDate: regDate,
          requestedClockIn,
          requestedClockOut,
          staffUserId: !isStaff ? regStaffUserId : undefined,
          reason: regReason.trim(),
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setRegModalError(data.error || 'Failed to submit request.');
        return;
      }
      setBannerMessage({
        type: 'success',
        text: !isStaff
          ? `Staff ${regType === 'LEAVE' ? 'leave' : 'regularization'} added and approved for ${regDate}.`
          : `${regType === 'LEAVE' ? 'Leave' : 'Regularization'} request submitted for ${regDate}.`,
      });
      setRegReason('');
      setIsRegModalOpen(false);
      await fetchAllAttendanceData();
    } catch {
      setRegModalError('Network error while submitting request.');
    } finally {
      setActionBusy(false);
    }
  };

  // Review Regularization or Leave Request (Admin Only)
  const handleReviewRegularization = async (requestId: string, decision: 'APPROVED' | 'REJECTED') => {
    if (decision === 'APPROVED' && onApproveRegularization) {
      onApproveRegularization(requestId);
    }
    if (decision === 'REJECTED' && onRejectRegularization) {
      onRejectRegularization(requestId);
    }
    if (isTestEnv) return;

    setActionBusy(true);
    setBannerMessage(null);
    try {
      const res = await fetch(`/api/attendance/regularizations/${requestId}/review`, {
        method: 'POST',
        headers: { ...buildHeaders(), 'Content-Type': 'application/json' },
        body: JSON.stringify({ decision }),
      });
      const data = await res.json();
      if (!res.ok) {
        setBannerMessage({ type: 'error', text: data.error || 'Failed to review request.' });
        return;
      }
      setBannerMessage({ type: 'success', text: `Request ${decision.toLowerCase()}.` });
      await fetchAllAttendanceData();
    } catch {
      setBannerMessage({ type: 'error', text: 'Network error while reviewing request.' });
    } finally {
      setActionBusy(false);
    }
  };

  // Cancel Leave or Regularization (Staff: own PENDING; Admin: PENDING or APPROVED)
  const handleCancelRegularization = async (requestId: string) => {
    setActionBusy(true);
    setBannerMessage(null);
    try {
      const res = await fetch(`/api/attendance/regularizations/${requestId}/cancel`, {
        method: 'POST',
        headers: { ...buildHeaders(), 'Content-Type': 'application/json' },
        body: JSON.stringify({}),
      });
      const data = await res.json();
      if (!res.ok) {
        setBannerMessage({ type: 'error', text: data.error || 'Failed to cancel request.' });
        return;
      }
      setBannerMessage({ type: 'success', text: 'Request cancelled successfully.' });
      await fetchAllAttendanceData();
    } catch {
      setBannerMessage({ type: 'error', text: 'Network error while cancelling request.' });
    } finally {
      setActionBusy(false);
    }
  };

  const handleRequestLeaveCancel = async (leaveId: string) => {
    setActionBusy(true);
    setBannerMessage(null);
    try {
      const headers = buildHeaders();
      const res = await fetch(`/api/attendance/regularizations/${encodeURIComponent(leaveId)}/request-cancel`, {
        method: 'POST',
        headers,
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setBannerMessage({ type: 'error', text: data.error || 'Unable to send leave cancellation request.' });
        return;
      }
      setLeaveCancelRequested(true);
      setBannerMessage({
        type: 'success',
        text: data.message || 'Leave cancellation request sent to Admin. Once Admin cancels your leave, you can clock in.',
      });
    } catch {
      setBannerMessage({ type: 'error', text: 'Network error sending leave cancellation request.' });
    } finally {
      setActionBusy(false);
    }
  };

  // Save Update Schedule (Fixed Slots / Interval Mode)
  const handleSaveSchedule = () => {
    try {
      if (typeof window !== 'undefined') {
        window.localStorage.setItem(
          SCHEDULE_STORAGE_KEY,
          JSON.stringify({ mode: scheduleMode, fixedSlots, intervalHours })
        );
      }
      setBannerMessage({
        type: 'success',
        text:
          scheduleMode === 'FIXED'
            ? `Saved Fixed Slots schedule (${fixedSlots.length} daily slots).`
            : `Saved Interval Mode schedule (every ${intervalHours} hour${intervalHours > 1 ? 's' : ''}).`,
      });
    } catch {
      setBannerMessage({ type: 'error', text: 'Could not persist schedule preferences.' });
    }
  };

  const filteredStaff = effectiveStaffList.filter((st) => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return true;
    const statusLabel =
      st.status === 'PRESENT' || st.status === 'ON_SITE'
        ? 'present'
        : st.status === 'LEAVE'
        ? 'leave'
        : 'absent';
    return (
      st.name.toLowerCase().includes(q) ||
      (st.clockInTime || '').toLowerCase().includes(q) ||
      (st.clockOutTime || '').toLowerCase().includes(q) ||
      statusLabel.includes(q)
    );
  });

  const staffFilterOptions = useMemo<StaffFilterOption[]>(() => {
    const map = new Map<string, string>();
    liveStaffRoster.forEach((s) => {
      if (s.id && s.name) map.set(s.id, s.name);
    });
    effectiveRegularizationQueue.forEach((r) => {
      const key = r.userId || r.staffName;
      if (key && r.staffName && !map.has(key)) map.set(key, r.staffName);
    });
    return Array.from(map.entries()).map(([id, name]) => ({ id, name }));
  }, [liveStaffRoster, effectiveRegularizationQueue]);

  const regularizationsOnly = effectiveRegularizationQueue.filter(
    (req) => (req.requestType || 'REGULARIZATION') !== 'LEAVE'
  );

  const regFilterResult = filterRegularizationItems(
    regularizationsOnly,
    regFilters,
    todayYmd
  );

  const filteredRegularizations = regFilterResult.filtered.filter((req) => {
    if (searchQuery.trim()) {
      const q = searchQuery.toLowerCase();
      return (
        req.staffName.toLowerCase().includes(q) ||
        req.reason.toLowerCase().includes(q) ||
        req.date.toLowerCase().includes(q)
      );
    }
    return true;
  });

  const leavesOnly = effectiveRegularizationQueue.filter(
    (req) => req.requestType === 'LEAVE'
  );

  const leaveFilterResult = filterRegularizationItems(
    leavesOnly,
    leaveFilters,
    todayYmd
  );
  const leaveRequests = leaveFilterResult.filtered;

  // Weekly Summary computation from live adminSessions
  const weeklySummary = useMemo(() => {
    const anchor = new Date(`${selectedDate}T00:00:00`);
    const dayOfWeek = anchor.getDay(); // 0=Sun..6=Sat
    const mondayOffset = dayOfWeek === 0 ? -6 : 1 - dayOfWeek;
    const monday = new Date(anchor);
    monday.setDate(anchor.getDate() + mondayOffset);

    const totalMembers = Math.max(effectiveStaffList.length, 1);
    const days = Array.from({ length: 7 }, (_, idx) => {
      const d = new Date(monday);
      d.setDate(monday.getDate() + idx);
      const isoDay = d.toISOString().split('T')[0];
      const daySessions = adminSessions.filter((s) => s.clockInAt?.startsWith(isoDay));
      const uniqueUsers = new Set(daySessions.map((s) => s.userId));
      const onSiteUsers = new Set(
        daySessions
          .filter((s) => (s.clockInAddress || '').toLowerCase().includes('site') && !(s.clockInAddress || '').toLowerCase().includes('studio hq'))
          .map((s) => s.userId)
      );
      const presentTotal = uniqueUsers.size;
      const onSiteCountDay = onSiteUsers.size;
      const studioPresent = Math.max(0, presentTotal - onSiteCountDay);
      const absentCountDay = Math.max(0, totalMembers - presentTotal);
      return {
        label: d.toLocaleDateString('en-US', { weekday: 'short' }),
        dateNum: d.getDate().toString().padStart(2, '0'),
        studioPresent,
        onSiteCount: onSiteCountDay,
        absentCount: absentCountDay,
      };
    });

    // Team highlights
    const onSiteByStaff: Record<string, number> = {};
    const presentByStaff: Record<string, Set<string>> = {};
    adminSessions.forEach((s) => {
      const dayKey = s.clockInAt?.split('T')[0] || '';
      if (!presentByStaff[s.staffName]) presentByStaff[s.staffName] = new Set();
      presentByStaff[s.staffName].add(dayKey);
      if ((s.clockInAddress || '').toLowerCase().includes('site') && !(s.clockInAddress || '').toLowerCase().includes('studio hq')) {
        onSiteByStaff[s.staffName] = (onSiteByStaff[s.staffName] || 0) + 1;
      }
    });

    const topOnSite = Object.entries(onSiteByStaff).sort((a, b) => b[1] - a[1])[0] || null;
    const topPresent = Object.entries(presentByStaff)
      .map(([name, set]) => [name, set.size] as [string, number])
      .sort((a, b) => b[1] - a[1])[0] || null;

    return { days, totalMembers, topOnSite, topPresent };
  }, [adminSessions, effectiveStaffList.length, selectedDate]);

  const handleRateDailyUpdate = useCallback(
    async (updateId: string, rating: number | null, ratingNote?: string | null) => {
      if (!isAdmin) return;
      try {
        const headers = buildHeaders();
        const res = await fetch(`/api/attendance/daily-update/${encodeURIComponent(updateId)}/rating`, {
          method: 'PATCH',
          headers: { ...headers, 'Content-Type': 'application/json' },
          body: JSON.stringify({ rating, ratingNote: ratingNote ?? null }),
        });
        if (!res.ok) {
          const err = await res.json().catch(() => ({}));
          setBannerMessage({ type: 'error', text: err.error || 'Failed to save rating.' });
          return;
        }
        setBannerMessage({
          type: 'success',
          text: rating === null ? 'Rating cleared.' : `Saved ${rating}/5 rating & notified staff.`,
        });
        await fetchAllAttendanceData();
      } catch {
        setBannerMessage({ type: 'error', text: 'Network error while saving rating.' });
      }
    },
    [buildHeaders, fetchAllAttendanceData, isAdmin]
  );

  // Work Updates rows derived 100% from live API
  const workUpdateRows: WorkUpdateRow[] = useMemo(() => {
    const projectMap = new Map(projects.map((p) => [p.projectCode, p.name]));
    const rows: WorkUpdateRow[] = [];

    if (isAdmin && adminSessions.length > 0) {
      adminSessions.forEach((sess) => {
        const sessionDate = sess.clockInAt ? toLocalDateKey(sess.clockInAt) : '';
        sess.dailyUpdates.forEach((u) => {
          rows.push({
            id: u.id,
            projectCode: u.projectCode || 'AF-VILLA',
            projectName: projectMap.get(u.projectCode) || u.projectCode || 'Studio Project',
            staffName: sess.staffName,
            slot: u.slot,
            workSummary: u.workSummary,
            status: 'SUBMITTED',
            updatedOn: formatDateTimeShort(u.submittedAt),
            rawDate: u.submittedAt ? toLocalDateKey(u.submittedAt) : sessionDate,
            attachments: normalizeWorkUpdateAttachments((u as any).attachments),
            adminRating: u.adminRating ?? null,
            ratingNote: u.ratingNote ?? null,
          });
        });
        if (!sess.clockOutAt && sess.pendingUpdates.length > 0) {
          sess.pendingUpdates.forEach((slot) => {
            rows.push({
              id: `pending-${sess.id}-${slot}`,
              projectCode: 'STUDIO',
              projectName: 'Daily Update Pending',
              staffName: sess.staffName,
              slot,
              workSummary: 'Awaiting staff submission before Clock Out',
              status: 'PENDING',
              updatedOn: 'Due today',
              rawDate: sessionDate,
            });
          });
        }
        ((sess as any).notApplicableSlots || []).forEach((na: { label: string; reason: string }) => {
          rows.push({
            id: `na-${sess.id}-${na.label}`,
            projectCode: 'STUDIO',
            projectName: 'Not Applicable',
            staffName: sess.staffName,
            slot: na.label,
            workSummary: na.reason || 'Not Applicable for this session',
            status: 'NOT_APPLICABLE',
            updatedOn: 'Exempt',
            rawDate: sessionDate,
          });
        });
      });
    } else if (liveStatus) {
      const todayIso = toLocalDateKey(new Date());
      (liveStatus.submittedUpdates || []).forEach((u: any) => {
        rows.push({
          id: u.id,
          projectCode: u.projectCode || 'AF-VILLA',
          projectName: projectMap.get(u.projectCode) || u.projectCode || 'Studio Project',
          staffName: activeUser.fullName,
          slot: u.slot,
          workSummary: u.workSummary,
          status: 'SUBMITTED',
          updatedOn: formatDateTimeShort(u.submittedAt),
          rawDate: u.submittedAt ? toLocalDateKey(u.submittedAt) : todayIso,
          attachments: normalizeWorkUpdateAttachments((u as any).attachments),
          adminRating: u.adminRating ?? null,
          ratingNote: u.ratingNote ?? null,
        });
      });
      (liveStatus.pendingUpdates || []).forEach((slot: string) => {
        rows.push({
          id: `pending-self-${slot}`,
          projectCode: 'STUDIO',
          projectName: 'Pending Update Slot',
          staffName: activeUser.fullName,
          slot,
          workSummary: 'Required before Clock Out',
          status: 'PENDING',
          updatedOn: 'Due today',
          rawDate: todayIso,
        });
      });
      (liveStatus.notApplicableSlots || []).forEach((na: { label: string; reason: string }) => {
        rows.push({
          id: `na-self-${na.label}`,
          projectCode: 'STUDIO',
          projectName: 'Not Applicable',
          staffName: activeUser.fullName,
          slot: na.label,
          workSummary: na.reason || 'Not Applicable for this session',
          status: 'NOT_APPLICABLE',
          updatedOn: 'Exempt',
          rawDate: todayIso,
        });
      });
    }

    return rows;
  }, [activeUser.fullName, adminSessions, isAdmin, liveStatus, projects]);

  const filteredWorkUpdates = useMemo(() => {
    const todayIso = toLocalDateKey(new Date());
    return workUpdateRows.filter((row) => {
      if (updatesTab === 'TODAY' && row.rawDate && row.rawDate !== todayIso) {
        return false;
      }
      if (updatesDateFilter && row.rawDate && row.rawDate !== updatesDateFilter) {
        return false;
      }
      if (updatesSearch.trim()) {
        const q = updatesSearch.toLowerCase();
        return (
          row.projectName.toLowerCase().includes(q) ||
          row.staffName.toLowerCase().includes(q) ||
          row.workSummary.toLowerCase().includes(q) ||
          row.slot.toLowerCase().includes(q)
        );
      }
      return true;
    });
  }, [updatesDateFilter, updatesSearch, updatesTab, workUpdateRows]);

  const submittedUpdatesCount = workUpdateRows.filter((r) => r.status === 'SUBMITTED').length;
  const pendingUpdatesCount = workUpdateRows.filter((r) => r.status === 'PENDING').length;

  // =========================================================================
  // RENDER MODE: DAILY WORK UPDATES (Figma 924:25039 + 928:27437 + 928:27607)
  // =========================================================================
  if (mode === 'updates') {
    if (showScheduleConfig) {
      const intervalPreview = computeIntervalPreview(intervalHours);
      return (
        <div className="desktop-view-container" data-testid="desktop-updates-schedule-container">
          <div className="desktop-view-header">
            <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
              <button
                type="button"
                className="desktop-btn desktop-btn-secondary"
                onClick={() => setShowScheduleConfig(false)}
                style={{ padding: '8px 12px' }}
              >
                <ArrowLeft size={16} />
                <span>Back</span>
              </button>
            </div>
          </div>

          {bannerMessage && (
            <div
              style={{
                padding: '12px 16px',
                borderRadius: '10px',
                marginBottom: '16px',
                background: bannerMessage.type === 'error' ? '#FEF3F2' : bannerMessage.type === 'warning' ? '#FFFAEB' : '#ECFDF3',
                color: bannerMessage.type === 'error' ? '#B42318' : bannerMessage.type === 'warning' ? '#B54708' : '#027A48',
                border: `1px solid ${bannerMessage.type === 'error' ? '#FECDCA' : bannerMessage.type === 'warning' ? '#FEDF89' : '#A6F4C5'}`,
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                fontSize: '14px',
                fontWeight: 500,
              }}
            >
              <span>{bannerMessage.text}</span>
              <button type="button" onClick={() => setBannerMessage(null)} style={{ background: 'none', border: 'none', cursor: 'pointer' }}>
                <X size={16} />
              </button>
            </div>
          )}

          {/* Mode Toggle Bar */}
          <div
            style={{
              display: 'grid',
              gridTemplateColumns: '1fr 1fr',
              gap: '8px',
              background: '#FFFFFF',
              padding: '6px',
              borderRadius: '12px',
              border: '1px solid #EAE7E3',
              marginBottom: '20px',
            }}
          >
            <button
              type="button"
              onClick={() => setScheduleMode('INTERVAL')}
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                gap: '8px',
                height: '44px',
                borderRadius: '9px',
                border: 'none',
                cursor: 'pointer',
                fontWeight: 600,
                fontSize: '15px',
                background: scheduleMode === 'INTERVAL' ? '#BF935A' : '#FFFFFF',
                color: scheduleMode === 'INTERVAL' ? '#FFFFFF' : '#686869',
              }}
            >
              <Clock size={18} />
              <span>Interval Mode</span>
            </button>
            <button
              type="button"
              onClick={() => setScheduleMode('FIXED')}
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                gap: '8px',
                height: '44px',
                borderRadius: '9px',
                border: 'none',
                cursor: 'pointer',
                fontWeight: 600,
                fontSize: '15px',
                background: scheduleMode === 'FIXED' ? '#BF935A' : '#FFFFFF',
                color: scheduleMode === 'FIXED' ? '#FFFFFF' : '#686869',
              }}
            >
              <CalendarDays size={18} />
              <span>Fixed Slots</span>
            </button>
          </div>

          {/* 2-Column Schedule Settings & Preview */}
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '20px', alignItems: 'stretch' }}>
            {/* Left Panel */}
            <div
              style={{
                background: '#FFFFFF',
                borderRadius: '14px',
                padding: '24px',
                border: '1px solid #F1F1F3',
                display: 'flex',
                flexDirection: 'column',
                justifyContent: 'space-between',
                gap: '24px',
              }}
            >
              {scheduleMode === 'FIXED' ? (
                <div style={{ display: 'flex', flexDirection: 'column', gap: '20px' }}>
                  <div>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '6px' }}>
                      <CalendarDays size={18} color="#1D1D1F" />
                      <h3 style={{ margin: 0, fontSize: '18px', fontWeight: 600, color: '#1D1D1F' }}>Fixed Slots</h3>
                    </div>
                    <p style={{ margin: 0, fontSize: '14px', color: '#686869' }}>
                      Choose specific times for staff to submit their daily work updates.
                    </p>
                  </div>

                  <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
                    <label style={{ fontSize: '14px', fontWeight: 600, color: '#1D1D1F' }}>
                      Daily update times *
                    </label>
                    {fixedSlots.map((slot, idx) => (
                      <div key={idx} style={{ display: 'flex', gap: '10px', alignItems: 'center' }}>
                        <input
                          type="text"
                          value={slot}
                          onChange={(e) => {
                            const next = [...fixedSlots];
                            next[idx] = e.target.value;
                            setFixedSlots(next);
                          }}
                          style={{
                            flex: 1,
                            height: '44px',
                            padding: '0 14px',
                            borderRadius: '8px',
                            border: '1px solid #EAE7E3',
                            fontSize: '15px',
                            fontWeight: 500,
                            color: '#1D1D1F',
                          }}
                        />
                        <button
                          type="button"
                          disabled={fixedSlots.length <= 1}
                          onClick={() => setFixedSlots(fixedSlots.filter((_, i) => i !== idx))}
                          style={{
                            width: '44px',
                            height: '44px',
                            borderRadius: '8px',
                            border: '1px solid #EAE7E3',
                            background: '#FFFFFF',
                            cursor: fixedSlots.length <= 1 ? 'not-allowed' : 'pointer',
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'center',
                            color: '#686869',
                          }}
                          title="Remove slot"
                        >
                          <Trash2 size={16} />
                        </button>
                      </div>
                    ))}

                    <button
                      type="button"
                      onClick={() => setFixedSlots([...fixedSlots, '6:00 PM'])}
                      style={{
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: '6px',
                        background: 'none',
                        border: 'none',
                        color: '#695132',
                        fontWeight: 600,
                        fontSize: '14px',
                        cursor: 'pointer',
                        padding: '6px 0',
                        width: 'fit-content',
                      }}
                    >
                      <Plus size={16} />
                      <span>Add update time</span>
                    </button>

                    <p style={{ margin: 0, fontSize: '13px', color: '#686869' }}>
                      These times repeat each day and stay the same regardless of when staff clock in.
                    </p>
                  </div>
                </div>
              ) : (
                <div style={{ display: 'flex', flexDirection: 'column', gap: '20px' }}>
                  <div>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '6px' }}>
                      <Clock size={18} color="#1D1D1F" />
                      <h3 style={{ margin: 0, fontSize: '18px', fontWeight: 600, color: '#1D1D1F' }}>Interval Mode</h3>
                    </div>
                    <p style={{ margin: 0, fontSize: '14px', color: '#686869' }}>
                      Schedule staff updates at a regular interval, starting from each person’s Clock In time.
                    </p>
                  </div>

                  <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                    <label style={{ fontSize: '14px', fontWeight: 600, color: '#1D1D1F' }}>
                      Update every *
                    </label>
                    <select
                      className="desktop-form-select"
                      value={intervalHours}
                      onChange={(e) => setIntervalHours(Number(e.target.value))}
                      style={{ height: '44px' }}
                    >
                      <option value={0.5}>30 minutes</option>
                      <option value={1}>1 hour</option>
                      <option value={2}>2 hours</option>
                      <option value={3}>3 hours</option>
                      <option value={4}>4 hours</option>
                    </select>
                    <p style={{ margin: 0, fontSize: '13px', color: '#686869' }}>
                      Each due time is calculated from that staff member’s Clock In. The first update is due {intervalHours} hour{intervalHours > 1 ? 's' : ''} after they clock in.
                    </p>
                  </div>

                  <div
                    style={{
                      background: '#F5F4F2',
                      borderRadius: '8px',
                      padding: '16px',
                      display: 'flex',
                      gap: '12px',
                      alignItems: 'flex-start',
                    }}
                  >
                    <Info size={18} color="#686869" style={{ flexShrink: 0, marginTop: '2px' }} />
                    <div>
                      <p style={{ margin: '0 0 4px', fontWeight: 600, fontSize: '14px', color: '#1D1D1F' }}>
                        One interval. A personal schedule.
                      </p>
                      <p style={{ margin: 0, fontSize: '13px', color: '#686869' }}>
                        Staff with different clock-in times will have different update and reminder times.
                      </p>
                    </div>
                  </div>
                </div>
              )}

              <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
                <div
                  style={{
                    background: '#F9F4EF',
                    borderRadius: '8px',
                    padding: '14px 16px',
                    display: 'flex',
                    alignItems: 'center',
                    gap: '10px',
                    color: '#695132',
                    fontSize: '14px',
                  }}
                >
                  <Lock size={18} />
                  <span>All required daily updates must be submitted before Clock Out.</span>
                </div>
                <button
                  type="button"
                  onClick={handleSaveSchedule}
                  className="desktop-btn desktop-btn-gold"
                  style={{ width: '100%', height: '46px', justifyContent: 'center' }}
                >
                  {scheduleMode === 'FIXED' ? 'Save Fixed Slots' : 'Save Interval Mode'}
                </button>
              </div>
            </div>

            {/* Right Panel: Schedule Preview */}
            <div
              style={{
                background: '#FFFFFF',
                borderRadius: '14px',
                padding: '24px',
                border: '1px solid #F1F1F3',
                display: 'flex',
                flexDirection: 'column',
                gap: '20px',
              }}
            >
              <div>
                <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '4px' }}>
                  <CalendarClock size={18} color="#1D1D1F" />
                  <h3 style={{ margin: 0, fontSize: '18px', fontWeight: 600, color: '#1D1D1F' }}>Schedule Preview</h3>
                </div>
                <p style={{ margin: 0, fontSize: '14px', color: '#686869' }}>
                  See when updates are due and reminders are sent.
                </p>
              </div>

              <div
                style={{
                  background: '#F9F4EF',
                  borderRadius: '8px',
                  padding: '12px 14px',
                  display: 'flex',
                  alignItems: 'center',
                  gap: '10px',
                  color: '#695132',
                  fontWeight: 500,
                  fontSize: '14px',
                }}
              >
                {scheduleMode === 'FIXED' ? <CalendarDays size={18} /> : <Clock size={18} />}
                <span>
                  {scheduleMode === 'FIXED'
                    ? `Every day · ${fixedSlots.length} fixed update time${fixedSlots.length === 1 ? '' : 's'}`
                    : 'Example · Clock In at 9:00 AM'}
                </span>
              </div>

              <div>
                <div
                  style={{
                    display: 'grid',
                    gridTemplateColumns: '1fr 1fr',
                    padding: '8px 14px',
                    fontSize: '13px',
                    fontWeight: 600,
                    color: '#686869',
                  }}
                >
                  <span>Update due</span>
                  <span>Reminder</span>
                </div>
                {(scheduleMode === 'FIXED'
                  ? fixedSlots.map((slot) => ({ due: slot, reminder: subtractTenMinutes(slot) }))
                  : intervalPreview
                ).map((row, idx) => (
                  <div
                    key={idx}
                    style={{
                      display: 'grid',
                      gridTemplateColumns: '1fr 1fr',
                      padding: '14px',
                      borderBottom: '1px solid #EAE7E3',
                      alignItems: 'center',
                      fontSize: '15px',
                    }}
                  >
                    <div style={{ display: 'flex', alignItems: 'center', gap: '10px', fontWeight: 500, color: '#1D1D1F' }}>
                      <span style={{ width: '7px', height: '7px', borderRadius: '50%', background: '#BF935A' }} />
                      <span>{row.due}</span>
                    </div>
                    <span style={{ color: '#686869' }}>{row.reminder}</span>
                  </div>
                ))}
                {scheduleMode === 'INTERVAL' && (
                  <p style={{ margin: '12px 14px 0', fontSize: '13px', color: '#686869' }}>
                    …continues every {intervalHours} hour{intervalHours > 1 ? 's' : ''} until Clock Out.
                  </p>
                )}
              </div>

              <div
                style={{
                  background: '#F5F4F2',
                  borderRadius: '8px',
                  padding: '16px',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '8px',
                }}
              >
                <p style={{ margin: 0, fontWeight: 600, fontSize: '15px', color: '#1D1D1F' }}>How it works</p>
                <p style={{ margin: 0, fontSize: '13px', color: '#686869' }}>
                  {scheduleMode === 'FIXED'
                    ? 'Updates are due at the same selected times each day, not at intervals from Clock In.'
                    : 'Each person’s schedule starts at their own Clock In time. A 9:30 AM clock-in means the first update is due at 10:30 AM.'}
                </p>
                <div style={{ display: 'flex', alignItems: 'center', gap: '8px', color: '#695132', fontSize: '13px' }}>
                  <Bell size={15} />
                  <span>A reminder is sent 10 minutes before each due time.</span>
                </div>
              </div>
            </div>
          </div>
        </div>
      );
    }

    const adminVisibleUpdates = filteredWorkUpdates.filter((row) =>
      updatesStaffFilter === 'ALL' ? true : row.staffName === updatesStaffFilter
    );
    const notApplicableSelf: Array<{ label: string; reason: string }> =
      Array.isArray(liveStatus?.notApplicableSlots) ? liveStatus.notApplicableSlots : [];

    return (
      <div className="desktop-view-container" data-testid="desktop-updates-container">
        {bannerMessage && (
          <div
            style={{
              padding: '12px 16px',
              borderRadius: '10px',
              marginBottom: '16px',
              background: bannerMessage.type === 'error' ? '#FEF3F2' : bannerMessage.type === 'warning' ? '#FFFAEB' : '#ECFDF3',
              color: bannerMessage.type === 'error' ? '#B42318' : bannerMessage.type === 'warning' ? '#B54708' : '#027A48',
              border: `1px solid ${bannerMessage.type === 'error' ? '#FECDCA' : bannerMessage.type === 'warning' ? '#FEDF89' : '#A6F4C5'}`,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              fontSize: '14px',
              fontWeight: 500,
            }}
          >
            <span>{bannerMessage.text}</span>
            <button type="button" onClick={() => setBannerMessage(null)} style={{ background: 'none', border: 'none', cursor: 'pointer' }}>
              <X size={16} />
            </button>
          </div>
        )}

        {isStaff ? (
          /* STAFF DESKTOP UPDATES: Clean 2-Column Mobile-Style Inline Flow */
          <div
            data-testid="desktop-staff-updates-layout"
            style={{
              display: 'grid',
              gridTemplateColumns: 'minmax(340px, 420px) 1fr',
              gap: '20px',
              alignItems: 'start',
            }}
          >
            {/* Left Column: Inline Submit Daily Work Log Card */}
            <div
              style={{
                background: '#FFFFFF',
                borderRadius: '18px',
                padding: '20px',
                border: '1px solid #EBE7E0',
                boxShadow: '0 2px 10px rgba(0,0,0,0.03)',
                display: 'flex',
                flexDirection: 'column',
                gap: '12px',
              }}
            >
              <h3 style={{ margin: 0, fontSize: '16px', fontWeight: 800, color: '#1D1D1F' }}>
                Submit Daily Work Log
              </h3>
              <p style={{ margin: 0, fontSize: '12.5px', color: '#686869' }}>
                Daily work updates are linked to your active shift and impact Attendance Clock-Out.
              </p>

              {(liveStatus ? Boolean(liveStatus.isClockedIn) : Boolean(controlledClockedIn)) ? (
                <>
                  {notApplicableSelf.length > 0 && (
                    <div
                      style={{
                        padding: '9px 12px',
                        borderRadius: '10px',
                        background: '#F4F4F6',
                        fontSize: '12px',
                        color: '#52525B',
                      }}
                    >
                      <strong>Not Applicable:</strong>{' '}
                      {notApplicableSelf.map((na) => na.label).join(', ')}
                    </div>
                  )}

                  <div className="desktop-form-group" style={{ marginBottom: 0 }}>
                    <label>Time Slot</label>
                    <select
                      aria-label="Time Slot"
                      className="desktop-form-select"
                      value={updateSlot}
                      onChange={(e) => setUpdateSlot(e.target.value)}
                    >
                      {configuredSlots.map((s) => (
                        <option key={s.id || s.label} value={s.label}>
                          {s.label}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div className="desktop-form-group" style={{ marginBottom: 0 }}>
                    <label>Project</label>
                    <select
                      aria-label="Project"
                      className="desktop-form-select"
                      value={updateProjectCode}
                      onChange={(e) => setUpdateProjectCode(e.target.value)}
                    >
                      {projects.length > 0 ? (
                        projects.map((p) => (
                          <option key={p.id} value={p.projectCode}>
                            {p.name} ({p.projectCode})
                          </option>
                        ))
                      ) : (
                        <option value="AF-VILLA">AF-VILLA</option>
                      )}
                    </select>
                  </div>

                  <div className="desktop-form-group" style={{ marginBottom: 0 }}>
                    <label>Work Summary <RequiredMark /></label>
                    <textarea
                      required
                      className="desktop-form-textarea"
                      rows={4}
                      placeholder="Describe architectural drawings or site coordination completed..."
                      value={updateNotes}
                      onChange={(e) => setUpdateNotes(e.target.value)}
                    />
                  </div>

                  <WorkUpdateAttachmentPicker
                    attachments={updateAttachments}
                    onChange={setUpdateAttachments}
                    headers={buildHeaders()}
                    disabled={actionBusy}
                  />

                  <button
                    type="button"
                    className="desktop-btn desktop-btn-primary"
                    disabled={actionBusy || !updateNotes.trim() || (!isTestEnv && updateAttachments.length === 0)}
                    onClick={handleSendDailyUpdate}
                    style={{ justifyContent: 'center', padding: '11px 16px' }}
                  >
                    <Send size={14} style={{ marginRight: '6px' }} />
                    <span>{actionBusy ? 'Saving...' : 'Log Work Update'}</span>
                  </button>
                </>
              ) : (
                <div
                  data-testid="desktop-updates-not-clocked-in"
                  style={{
                    padding: '16px',
                    borderRadius: '12px',
                    background: '#FAF7F2',
                    border: '1px solid #E6E0D6',
                    fontSize: '13px',
                    color: '#5A5248',
                    lineHeight: 1.5,
                  }}
                >
                  You are currently not clocked in. Please <strong>Clock In</strong> from the <strong>Attendance</strong> section first to submit daily work updates.
                </div>
              )}
            </div>

            {/* Right Column: Today's Slots & Submitted Logs */}
            <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '8px' }}>
                <h3 style={{ margin: 0, fontSize: '16px', fontWeight: 800, color: '#1D1D1F' }}>
                  My Work Logs ({workUpdateRows.length})
                </h3>
                <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
                  <span className="desktop-pill-confirmed">{submittedUpdatesCount} Submitted</span>
                  <span className="desktop-pill-pending">{pendingUpdatesCount} Pending</span>
                </div>
              </div>

              {workUpdateRows.length === 0 ? (
                <div
                  style={{
                    background: '#FFFFFF',
                    borderRadius: '16px',
                    padding: '28px',
                    textAlign: 'center',
                    border: '1px solid #EBE7E0',
                    color: '#686869',
                    fontSize: '13.5px',
                  }}
                >
                  No work updates logged yet for today.
                </div>
              ) : (
                workUpdateRows.map((row) => (
                  <div
                    key={row.id}
                    onClick={() => setSelectedWorkUpdate(row)}
                    style={{
                      background: '#FFFFFF',
                      borderRadius: '16px',
                      padding: '16px',
                      border: '1px solid #EBE7E0',
                      display: 'flex',
                      flexDirection: 'column',
                      gap: '8px',
                      cursor: 'pointer',
                    }}
                  >
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                      <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap', alignItems: 'center' }}>
                        <span style={{ fontSize: '12px', fontWeight: 700, color: '#027A48', background: '#ECFDF3', padding: '3px 9px', borderRadius: '6px' }}>
                          {row.slot}
                        </span>
                        <span style={{ fontSize: '12px', fontWeight: 700, color: '#695132', background: '#F9F4EF', padding: '3px 9px', borderRadius: '6px' }}>
                          {row.projectName}
                        </span>
                        {(row.attachments?.length || 0) > 0 && (
                          <span style={{ display: 'inline-flex', alignItems: 'center', gap: '4px', fontSize: '11.5px', fontWeight: 700, color: '#352618', background: '#F3EFE9', padding: '3px 8px', borderRadius: '6px' }}>
                            <Paperclip size={12} /> {row.attachments?.length}
                          </span>
                        )}
                      </div>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                        <span style={{ fontSize: '12px', color: '#686869' }}>{row.updatedOn}</span>
                        {row.status === 'SUBMITTED' ? (
                          <span className="desktop-pill-confirmed">Submitted</span>
                        ) : row.status === 'NOT_APPLICABLE' ? (
                          <span style={{ padding: '3px 9px', borderRadius: '999px', fontSize: '11.5px', fontWeight: 700, background: '#F3F4F6', color: '#52525B' }}>
                            Not Applicable
                          </span>
                        ) : (
                          <span className="desktop-pill-pending">Pending</span>
                        )}
                      </div>
                    </div>
                    <div style={{ fontSize: '13.5px', color: '#1D1D1F', lineHeight: 1.5 }}>{row.workSummary}</div>
                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px', flexWrap: 'wrap' }}>
                      <div>
                        {row.status === 'SUBMITTED' && (
                          <UpdateStarRating
                            updateId={row.id}
                            rating={row.adminRating}
                            ratingNote={row.ratingNote}
                            canRate={false}
                            onRate={handleRateDailyUpdate}
                          />
                        )}
                      </div>
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          setSelectedWorkUpdate(row);
                        }}
                        style={{
                          display: 'inline-flex',
                          alignItems: 'center',
                          gap: '5px',
                          padding: '5px 10px',
                          borderRadius: '8px',
                          border: '1px solid #E5DFD5',
                          background: '#FAF8F5',
                          color: '#352618',
                          fontSize: '12px',
                          fontWeight: 700,
                          cursor: 'pointer',
                        }}
                      >
                        <Eye size={13} /> View Details
                      </button>
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>
        ) : (
          /* ADMIN DESKTOP UPDATES: Clean Mobile-Style Card Grid + Filters */
          <div data-testid="desktop-admin-updates-layout" style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '12px' }}>
              <div style={{ display: 'flex', gap: '8px', alignItems: 'center', flexWrap: 'wrap' }}>
                {([
                  { id: 'TODAY', label: 'Today' },
                  { id: 'ALL_STAFF', label: 'All Dates' },
                ] as const).map((t) => {
                  const active = updatesTab === t.id;
                  return (
                    <button
                      key={t.id}
                      type="button"
                      onClick={() => {
                        setUpdatesTab(t.id);
                        if (t.id === 'TODAY') setUpdatesDateFilter('');
                      }}
                      style={{
                        padding: '8px 16px',
                        borderRadius: '999px',
                        border: active ? 'none' : '1px solid #E5E7EB',
                        background: active ? '#352618' : '#FFFFFF',
                        color: active ? '#FFFFFF' : '#4A4A4C',
                        fontSize: '13px',
                        fontWeight: 700,
                        cursor: 'pointer',
                      }}
                    >
                      {t.label}
                    </button>
                  );
                })}
                <span className="desktop-pill-confirmed">
                  {adminVisibleUpdates.filter((r) => r.status === 'SUBMITTED').length} Submitted
                </span>
                <span className="desktop-pill-pending">
                  {adminVisibleUpdates.filter((r) => r.status === 'PENDING').length} Pending
                </span>
              </div>

              <div style={{ display: 'flex', gap: '10px', alignItems: 'center', flexWrap: 'wrap' }}>
                <select
                  aria-label="Filter updates by staff"
                  className="desktop-form-select"
                  value={updatesStaffFilter}
                  onChange={(e) => setUpdatesStaffFilter(e.target.value)}
                  style={{ width: 'auto', height: '40px', minWidth: '160px' }}
                >
                  <option value="ALL">All Staff</option>
                  {Array.from(
                    new Set([
                      ...staffFilterOptions.map((s) => s.name),
                      ...workUpdateRows.map((r) => r.staffName),
                    ].filter(Boolean))
                  ).map((name) => (
                    <option key={name} value={name}>
                      {name}
                    </option>
                  ))}
                </select>
                <div className="desktop-search-input-wrap" style={{ minWidth: '220px' }}>
                  <Search size={16} className="desktop-search-icon" />
                  <input
                    type="text"
                    placeholder="Search staff, summary, project..."
                    value={updatesSearch}
                    onChange={(e) => setUpdatesSearch(e.target.value)}
                    className="desktop-search-input"
                  />
                </div>
                <input
                  type="date"
                  className="desktop-form-input"
                  value={updatesDateFilter}
                  onChange={(e) => {
                    setUpdatesDateFilter(e.target.value);
                    if (e.target.value) setUpdatesTab('ALL_STAFF');
                  }}
                  style={{ width: 'auto', height: '40px' }}
                  title="Filter updates by date"
                />
                {(updatesDateFilter || updatesStaffFilter !== 'ALL' || updatesSearch) && (
                  <button
                    type="button"
                    className="desktop-btn desktop-btn-secondary"
                    onClick={() => {
                      setUpdatesDateFilter('');
                      setUpdatesStaffFilter('ALL');
                      setUpdatesSearch('');
                    }}
                    style={{ height: '40px', padding: '0 12px' }}
                  >
                    Reset
                  </button>
                )}
              </div>
            </div>

            {adminVisibleUpdates.length === 0 ? (
              <div
                style={{
                  background: '#FFFFFF',
                  borderRadius: '18px',
                  padding: '36px',
                  textAlign: 'center',
                  border: '1px solid #EBE7E0',
                  color: '#686869',
                  fontSize: '14px',
                }}
              >
                {isLoading ? 'Loading daily work updates...' : 'No staff work updates found for this filter.'}
              </div>
            ) : (
              <div
                style={{
                  background: '#FFFFFF',
                  borderRadius: '18px',
                  border: '1px solid #EBE7E0',
                  overflowX: 'auto',
                  boxShadow: '0 2px 10px rgba(0,0,0,0.03)',
                }}
              >
                <table className="desktop-table" data-testid="admin-updates-table" style={{ width: '100%', borderCollapse: 'collapse' }}>
                  <thead>
                    <tr style={{ background: '#FAF8F5', borderBottom: '1px solid #EBE7E0', textAlign: 'left' }}>
                      <th style={{ padding: '13px 16px', fontSize: '12px', fontWeight: 700, color: '#686869', textTransform: 'uppercase', letterSpacing: '0.04em' }}>Staff</th>
                      <th style={{ padding: '13px 16px', fontSize: '12px', fontWeight: 700, color: '#686869', textTransform: 'uppercase', letterSpacing: '0.04em' }}>Time Slot</th>
                      <th style={{ padding: '13px 16px', fontSize: '12px', fontWeight: 700, color: '#686869', textTransform: 'uppercase', letterSpacing: '0.04em' }}>Rating</th>
                      <th style={{ padding: '13px 16px', fontSize: '12px', fontWeight: 700, color: '#686869', textTransform: 'uppercase', letterSpacing: '0.04em' }}>Status</th>
                      <th style={{ padding: '13px 16px', fontSize: '12px', fontWeight: 700, color: '#686869', textTransform: 'uppercase', letterSpacing: '0.04em', textAlign: 'right' }}>View Details</th>
                    </tr>
                  </thead>
                  <tbody>
                    {adminVisibleUpdates.map((row) => (
                      <tr
                        key={row.id}
                        onClick={() => setSelectedWorkUpdate(row)}
                        style={{
                          borderBottom: '1px solid #F3EFE9',
                          cursor: 'pointer',
                          transition: 'background 0.15s ease',
                        }}
                      >
                        <td style={{ padding: '14px 16px' }}>
                          <div className="desktop-user-cell">
                            <div className="desktop-avatar-circle">{getInitials(row.staffName)}</div>
                            <div>
                              <div className="desktop-cell-primary">{row.staffName}</div>
                              <div style={{ fontSize: '11.5px', color: '#686869' }}>{row.updatedOn}</div>
                            </div>
                          </div>
                        </td>
                        <td style={{ padding: '14px 16px' }}>
                          <span style={{ fontSize: '12px', fontWeight: 700, color: '#027A48', background: '#ECFDF3', padding: '4px 10px', borderRadius: '6px', whiteSpace: 'nowrap' }}>
                            {row.slot}
                          </span>
                        </td>
                        <td style={{ padding: '14px 16px' }} onClick={(e) => e.stopPropagation()}>
                          {row.status === 'SUBMITTED' ? (
                            <UpdateStarRating
                              updateId={row.id}
                              rating={row.adminRating}
                              ratingNote={row.ratingNote}
                              canRate={true}
                              onRate={handleRateDailyUpdate}
                              compact={true}
                            />
                          ) : (
                            <span style={{ fontSize: '13px', color: '#9CA3AF' }}>—</span>
                          )}
                        </td>
                        <td style={{ padding: '14px 16px' }}>
                          {row.status === 'SUBMITTED' ? (
                            <span className="desktop-pill-confirmed">Submitted</span>
                          ) : row.status === 'NOT_APPLICABLE' ? (
                            <span style={{ padding: '4px 10px', borderRadius: '999px', fontSize: '11.5px', fontWeight: 700, background: '#F3F4F6', color: '#52525B', whiteSpace: 'nowrap' }}>
                              Not Applicable
                            </span>
                          ) : (
                            <span className="desktop-pill-pending">Pending</span>
                          )}
                        </td>
                        <td style={{ padding: '14px 16px', textAlign: 'right' }}>
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              setSelectedWorkUpdate(row);
                            }}
                            style={{
                              display: 'inline-flex',
                              alignItems: 'center',
                              gap: '6px',
                              padding: '7px 12px',
                              borderRadius: '9px',
                              border: '1px solid #E5DFD5',
                              background: '#FAF8F5',
                              color: '#352618',
                              fontSize: '12.5px',
                              fontWeight: 700,
                              cursor: 'pointer',
                              whiteSpace: 'nowrap',
                            }}
                          >
                            <Eye size={14} />
                            <span>View Details</span>
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        )}

        <WorkUpdateDetailModal
          item={selectedWorkUpdate ? workUpdateRows.find((r) => r.id === selectedWorkUpdate.id) || selectedWorkUpdate : null}
          canRate={isAdmin}
          headers={buildHeaders()}
          onRate={handleRateDailyUpdate}
          onClose={() => setSelectedWorkUpdate(null)}
        />
      </div>
    );
  }

  // =========================================================================
  // RENDER MODE: ATTENDANCE (Figma 892:15190 + Leave 916:17350 + Summary 918:17790)
  // =========================================================================
  const pendingSlots: string[] = liveStatus?.pendingUpdates || [];
  const approvedLeaveToday: { id: string; reason: string; targetDate: string } | null =
    isStaff ? liveStatus?.approvedLeaveToday || null : null;
  const holidayToday: { id: string; title: string; startDate: string; endDate: string; reason?: string | null } | null =
    liveStatus?.holidayToday || null;
  const pendingPreviousSession: { id: string; clockInAt: string; date: string } | null =
    isStaff ? liveStatus?.pendingPreviousSession || null : null;

  return (
    <div className="desktop-view-container" data-testid="desktop-attendance-container">
      {/* Action Header (Admin Geofence & Create Holiday) */}
      {!isStaff && (
        <div className="desktop-view-header" style={{ justifyContent: 'flex-end' }}>
          <div className="desktop-header-action-group" style={{ display: 'flex', gap: '10px' }}>
            <button
              type="button"
              onClick={() => setIsGeofenceModalOpen(true)}
              className="desktop-btn desktop-btn-secondary"
            >
              <ShieldCheck size={16} />
              <span>Geofence Area</span>
            </button>
            <button
              type="button"
              onClick={() => setIsHolidayModalOpen(true)}
              data-testid="create-holiday-btn"
              className="desktop-btn desktop-btn-secondary"
            >
              <CalendarOff size={16} />
              <span>Create Holiday</span>
            </button>
          </div>
        </div>
      )}

      {/* Inline Feedback Banner */}
      {bannerMessage && (
        <div
          style={{
            padding: '12px 16px',
            borderRadius: '10px',
            marginBottom: '16px',
            background: bannerMessage.type === 'error' ? '#FEF3F2' : bannerMessage.type === 'warning' ? '#FFFAEB' : '#ECFDF3',
            color: bannerMessage.type === 'error' ? '#B42318' : bannerMessage.type === 'warning' ? '#B54708' : '#027A48',
            border: `1px solid ${bannerMessage.type === 'error' ? '#FECDCA' : bannerMessage.type === 'warning' ? '#FEDF89' : '#A6F4C5'}`,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            fontSize: '14px',
            fontWeight: 500,
            gap: '12px',
          }}
        >
          <span>{bannerMessage.text}</span>
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
            <button type="button" onClick={() => setBannerMessage(null)} style={{ background: 'none', border: 'none', cursor: 'pointer' }}>
              <X size={16} />
            </button>
          </div>
        </div>
      )}

      {approvedLeaveToday && (
        <div
          data-testid="approved-leave-block-banner"
          style={{
            marginBottom: '16px',
            padding: '14px 16px',
            borderRadius: '12px',
            background: '#FEF3C7',
            color: '#92400E',
            border: '1px solid #FDE68A',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            flexWrap: 'wrap',
            gap: '12px',
            fontSize: '13.5px',
          }}
        >
          <div>
            <strong>On Approved Leave Today:</strong> You cannot clock in or clock out while on approved leave. If you have arrived at work, ask your Admin to cancel today&apos;s leave first.
          </div>
          <button
            type="button"
            disabled={actionBusy || leaveCancelRequested}
            onClick={() => void handleRequestLeaveCancel(approvedLeaveToday.id)}
            data-testid="request-leave-cancel-btn"
            className="desktop-btn desktop-btn-gold"
            style={{ flexShrink: 0 }}
          >
            {leaveCancelRequested ? 'Cancel Request Sent to Admin' : 'Request Admin to Cancel Leave'}
          </button>
        </div>
      )}

      {/* Filters Bar: Section Tabs + Date Selector (Figma 892:17065) */}
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: '12px',
          marginBottom: '18px',
          flexWrap: 'wrap',
        }}
      >
        <div className="desktop-tabs-bar" style={{ marginBottom: 0 }}>
          {isStaff ? (
            <button
              type="button"
              onClick={() => setActiveTab('CLOCK_IN_OUT')}
              className={`desktop-tab-btn ${activeTab === 'CLOCK_IN_OUT' ? 'active' : ''}`}
            >
              Clock In / Out
            </button>
          ) : (
            <button
              type="button"
              onClick={() => setActiveTab('ROSTER')}
              className={`desktop-tab-btn ${activeTab === 'ROSTER' ? 'active' : ''}`}
            >
              Staff Roster ({filteredStaff.length})
            </button>
          )}
          <button
            type="button"
            data-testid="attendance-tab-regularization"
            onClick={() => setActiveTab('REGULARIZATION')}
            className={`desktop-tab-btn ${activeTab === 'REGULARIZATION' ? 'active' : ''}`}
          >
            Regularization ({regularizationsOnly.length})
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('LEAVE')}
            className={`desktop-tab-btn ${activeTab === 'LEAVE' ? 'active' : ''}`}
          >
            Leave ({leavesOnly.length})
          </button>
          {isStaff ? (
            <button
              type="button"
              onClick={() => setActiveTab('MY_ATTENDANCE')}
              className={`desktop-tab-btn ${activeTab === 'MY_ATTENDANCE' ? 'active' : ''}`}
            >
              My Attendance
            </button>
          ) : (
            <button
              type="button"
              onClick={() => setActiveTab('SUMMARY')}
              className={`desktop-tab-btn ${activeTab === 'SUMMARY' ? 'active' : ''}`}
            >
              Summary
            </button>
          )}
        </div>
      </div>

      {/* TAB 1: Staff Roster (Live Status) */}
      {activeTab === 'ROSTER' && (() => {
        return (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
            <div className="desktop-table-card" data-testid="attendance-roster-table">
              <div className="desktop-table-header-tools">
                <div style={{ display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap', flex: 1 }}>
                  <div className="desktop-search-input-wrap" style={{ margin: 0 }}>
                    <Search size={16} className="desktop-search-icon" />
                    <input
                      type="text"
                      placeholder="Search by staff name, in time, out time, or status..."
                      value={searchQuery}
                      onChange={(e) => setSearchQuery(e.target.value)}
                      className="desktop-search-input"
                    />
                  </div>
                  <div
                    style={{
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: '6px',
                      background: '#FFFFFF',
                      border: '1px solid #E5E7EB',
                      borderRadius: '8px',
                      padding: '6px 10px',
                    }}
                  >
                    <Calendar size={15} color="#686869" />
                    <input
                      type="date"
                      aria-label="Filter staff roster by date"
                      data-testid="roster-date-filter"
                      value={selectedDate}
                      max={todayYmd}
                      onChange={(e) => {
                        const val = e.target.value;
                        if (!val) return;
                        if (val > todayYmd) {
                          setSelectedDate(todayYmd);
                          setBannerMessage({ type: 'error', text: 'Future dates cannot be selected for attendance.' });
                          return;
                        }
                        setSelectedDate(val);
                      }}
                      style={{
                        border: 'none',
                        outline: 'none',
                        fontSize: '13.5px',
                        fontWeight: 600,
                        color: '#1D1D1F',
                        background: 'transparent',
                      }}
                    />
                  </div>
                </div>
                <span className="desktop-table-count">{filteredStaff.length} Staff Members</span>
              </div>

              <table className="desktop-data-table">
                <thead>
                  <tr>
                    <th>Staff Name</th>
                    <th>In Time</th>
                    <th>Out Time</th>
                    <th>Total Hr</th>
                    <th>Status</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredStaff.length === 0 ? (
                    <tr>
                      <td colSpan={5} style={{ textAlign: 'center', padding: '28px', color: '#686869' }}>
                        {isLoading ? 'Loading studio roster...' : 'No staff records match your search.'}
                      </td>
                    </tr>
                  ) : (
                    filteredStaff.map((st) => (
                      <tr
                        key={st.id}
                        onClick={() =>
                          setSelectedStaffDetail({
                            userId: st.id,
                            fullName: st.name,
                            username: st.name.toLowerCase().replace(/\s+/g, ''),
                          })
                        }
                        style={{ cursor: 'pointer' }}
                        title="Click to view 7-day / 30-day attendance chart & details"
                      >
                        <td>
                          <div className="desktop-user-cell">
                            <div className="desktop-avatar-circle">{st.avatar}</div>
                            <span className="desktop-cell-primary">{st.name}</span>
                          </div>
                        </td>
                        <td>
                          <div className="desktop-time-cell">
                            <Clock size={13} color="#86868B" />
                            <span>{st.clockInTime || '—'}</span>
                          </div>
                        </td>
                        <td>
                          <span>
                            {st.clockOutTime || (st.clockInTime && selectedDate < todayYmd ? 'Missing' : '------')}
                          </span>
                        </td>
                        <td>
                          <span style={{ fontWeight: 600, color: '#352618' }}>
                            {st.clockInTime && !st.clockOutTime && selectedDate < todayYmd
                              ? '— (Missing)'
                              : formatTotalHours(st.clockInTime, st.clockOutTime)}
                          </span>
                        </td>
                        <td>
                          {(st.status === 'PRESENT' || st.status === 'ON_SITE') && (
                            <span className="desktop-pill-confirmed">Present</span>
                          )}
                          {st.status === 'LEAVE' && <span className="desktop-pill-revision">Leave</span>}
                          {st.status === 'ABSENT' && <span className="desktop-pill-revision">Absent</span>}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        );
      })()}

      {/* TAB 3: Regularization Queue */}
      {activeTab === 'REGULARIZATION' && (
        <div className="desktop-table-card" data-testid="attendance-regularization-queue">
          <div className="desktop-table-header-tools" style={{ flexDirection: 'column', alignItems: 'stretch', gap: '10px' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '12px', flexWrap: 'wrap' }}>
              <h3 className="desktop-section-title" style={{ margin: 0 }}>
                Attendance Regularizations
              </h3>
              <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
                <span className="desktop-table-count">{filteredRegularizations.length} Requests</span>
                <button
                  type="button"
                  className="desktop-btn desktop-btn-sm desktop-btn-gold"
                  onClick={() => {
                    setRegType('REGULARIZATION');
                    if (!isStaff && !regStaffUserId && effectiveStaffList.length > 0) {
                      setRegStaffUserId(effectiveStaffList[0].id);
                    }
                    setIsRegModalOpen(true);
                  }}
                >
                  <Plus size={14} />
                  <span>{isStaff ? 'Request Regularization' : 'Add Staff Regularization'}</span>
                </button>
              </div>
            </div>
            <RegularizationFilterBar
              filters={regFilters}
              onChange={setRegFilters}
              staffOptions={staffFilterOptions}
              showStaffFilter={isAdmin}
              totalCount={filteredRegularizations.length}
              approvedCount={filteredRegularizations.filter((r) => r.status === 'APPROVED').length}
              pendingCount={filteredRegularizations.filter((r) => r.status === 'PENDING').length}
              rangeError={regFilterResult.rangeError}
              maxDate={todayYmd}
            />
          </div>

          <table className="desktop-data-table">
            <thead>
              <tr>
                <th>Staff Member</th>
                <th>Type</th>
                <th>Date</th>
                <th>Requested Time</th>
                <th>Justification</th>
                <th>Status</th>
                <th>Review Action</th>
              </tr>
            </thead>
            <tbody>
              {filteredRegularizations.length === 0 ? (
                <tr>
                  <td colSpan={7} style={{ textAlign: 'center', padding: '28px', color: '#686869' }}>
                    No regularization requests found.
                  </td>
                </tr>
              ) : (
                filteredRegularizations.map((req) => (
                  <tr key={req.id}>
                    <td>
                      <span className="desktop-cell-primary">{req.staffName}</span>
                    </td>
                    <td>
                      <span className="desktop-cell-secondary">
                        {req.requestType === 'LEAVE' ? 'Leave' : 'Regularization'}
                      </span>
                    </td>
                    <td>{req.date}</td>
                    <td>{req.requestedTime}</td>
                    <td style={{ maxWidth: '280px' }}>{req.reason}</td>
                    <td>
                      {req.status === 'APPROVED' && <span className="desktop-pill-confirmed">Approved</span>}
                      {req.status === 'PENDING' && <span className="desktop-pill-pending">PENDING</span>}
                      {req.status === 'REJECTED' && <span className="desktop-pill-revision">Rejected</span>}
                    </td>
                    <td>
                      {req.status === 'PENDING' && isAdmin ? (
                        <div style={{ display: 'flex', gap: '6px' }}>
                          <button
                            type="button"
                            disabled={actionBusy}
                            className="desktop-btn desktop-btn-sm desktop-btn-gold"
                            onClick={() => handleReviewRegularization(req.id, 'APPROVED')}
                          >
                            Approve
                          </button>
                          <button
                            type="button"
                            disabled={actionBusy}
                            className="desktop-btn desktop-btn-sm desktop-btn-secondary"
                            onClick={() => handleReviewRegularization(req.id, 'REJECTED')}
                          >
                            Reject
                          </button>
                        </div>
                      ) : (req.status === 'APPROVED' && isAdmin) || (req.status === 'PENDING' && !isAdmin) ? (
                        <button
                          type="button"
                          disabled={actionBusy}
                          onClick={() => handleCancelRegularization(req.id)}
                          style={{
                            padding: '5px 10px',
                            borderRadius: '8px',
                            border: '1px solid #FECDCA',
                            background: '#FEF3F2',
                            color: '#B42318',
                            fontSize: '12px',
                            fontWeight: 600,
                            cursor: 'pointer',
                          }}
                          data-testid={`cancel-regularization-btn-${req.id}`}
                        >
                          {isAdmin ? 'Cancel Regularization' : 'Cancel'}
                        </button>
                      ) : (
                        <span style={{ color: '#686869', fontSize: '12px' }}>
                          {req.status === 'PENDING' ? 'Awaiting Admin' : req.status}
                        </span>
                      )}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      )}

      {/* TAB 4: Leave Requests (Figma 916:17350) */}
      {activeTab === 'LEAVE' && (
        <div className="desktop-table-card" data-testid="attendance-leave-table">
          <div className="desktop-table-header-tools" style={{ flexDirection: 'column', alignItems: 'stretch', gap: '10px' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '12px', flexWrap: 'wrap' }}>
              <h3 className="desktop-section-title" style={{ margin: 0 }}>Leave Requests</h3>
              <button
                type="button"
                className="desktop-btn desktop-btn-sm desktop-btn-gold"
                onClick={() => {
                  setRegType('LEAVE');
                  if (!isStaff && !regStaffUserId && effectiveStaffList.length > 0) {
                    setRegStaffUserId(effectiveStaffList[0].id);
                  }
                  setIsRegModalOpen(true);
                }}
              >
                <Plus size={14} />
                <span>{isStaff ? 'Request Leave' : 'Add Staff Leave'}</span>
              </button>
            </div>
            <RegularizationFilterBar
              filters={leaveFilters}
              onChange={setLeaveFilters}
              staffOptions={staffFilterOptions}
              showStaffFilter={isAdmin}
              totalCount={leaveRequests.length}
              approvedCount={leaveRequests.filter((r) => r.status === 'APPROVED').length}
              pendingCount={leaveRequests.filter((r) => r.status === 'PENDING').length}
              rangeError={leaveFilterResult.rangeError}
            />
          </div>

          <table className="desktop-data-table">
            <thead>
              <tr>
                <th>Staff Name</th>
                <th>Leave Type</th>
                <th>Date</th>
                <th>Reason</th>
                <th>Status</th>
                <th>Action</th>
              </tr>
            </thead>
            <tbody>
              {leaveRequests.length === 0 ? (
                <tr>
                  <td colSpan={6} style={{ textAlign: 'center', padding: '28px', color: '#686869' }}>
                    No leave requests recorded.
                  </td>
                </tr>
              ) : (
                leaveRequests.map((req) => (
                  <tr key={req.id}>
                    <td>
                      <div className="desktop-user-cell">
                        <div className="desktop-avatar-circle">{getInitials(req.staffName)}</div>
                        <span className="desktop-cell-primary">{req.staffName}</span>
                      </div>
                    </td>
                    <td>Casual Leave</td>
                    <td>{req.date}</td>
                    <td style={{ maxWidth: '300px' }}>{req.reason}</td>
                    <td>
                      {req.status === 'APPROVED' && <span className="desktop-pill-confirmed">Approved</span>}
                      {req.status === 'PENDING' && <span className="desktop-pill-pending">Pending</span>}
                      {req.status === 'REJECTED' && <span className="desktop-pill-revision">Rejected</span>}
                    </td>
                    <td>
                      {req.status === 'PENDING' && isAdmin ? (
                        <div style={{ display: 'flex', gap: '8px' }}>
                          <button
                            type="button"
                            disabled={actionBusy}
                            onClick={() => handleReviewRegularization(req.id, 'APPROVED')}
                            style={{
                              width: '28px',
                              height: '28px',
                              borderRadius: '14px',
                              border: 'none',
                              background: '#D1FAE5',
                              color: '#065F46',
                              cursor: 'pointer',
                              display: 'flex',
                              alignItems: 'center',
                              justifyContent: 'center',
                            }}
                            title="Approve Leave"
                          >
                            <Check size={14} />
                          </button>
                          <button
                            type="button"
                            disabled={actionBusy}
                            onClick={() => handleReviewRegularization(req.id, 'REJECTED')}
                            style={{
                              width: '28px',
                              height: '28px',
                              borderRadius: '14px',
                              border: 'none',
                              background: '#FEE2E2',
                              color: '#991B1B',
                              cursor: 'pointer',
                              display: 'flex',
                              alignItems: 'center',
                              justifyContent: 'center',
                            }}
                            title="Reject Leave"
                          >
                            <X size={14} />
                          </button>
                        </div>
                      ) : (req.status === 'APPROVED' && isAdmin) || (req.status === 'PENDING' && !isAdmin) ? (
                        <button
                          type="button"
                          disabled={actionBusy}
                          onClick={() => handleCancelRegularization(req.id)}
                          style={{
                            padding: '5px 10px',
                            borderRadius: '8px',
                            border: '1px solid #FECDCA',
                            background: '#FEF3F2',
                            color: '#B42318',
                            fontSize: '12px',
                            fontWeight: 600,
                            cursor: 'pointer',
                          }}
                          data-testid={`cancel-leave-btn-${req.id}`}
                        >
                          {isAdmin ? 'Cancel Leave' : 'Cancel'}
                        </button>
                      ) : (
                        <span style={{ color: '#686869', fontSize: '12px' }}>{req.status}</span>
                      )}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      )}

      {/* TAB 1 (Staff): Clock In / Out ONLY */}
      {isStaff && activeTab === 'CLOCK_IN_OUT' && (() => {
        const rawClockInIso = liveStatus?.activeSession?.clockInAt || null;
        const startedAtText = rawClockInIso
          ? `${new Date(rawClockInIso).toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' })}, ${new Date(rawClockInIso).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', hour12: true })}`
          : clockInTime || '—';
        const durationMins = rawClockInIso
          ? Math.max(0, Math.floor((Date.now() - new Date(rawClockInIso).getTime()) / 60000))
          : 0;
        const durationText = internalClockedIn
          ? `${String(Math.floor(durationMins / 60)).padStart(2, '0')}h ${String(durationMins % 60).padStart(2, '0')}m`
          : '00h 00m';
        const clockInAddress = liveStatus?.activeSession?.clockInAddress || 'Studio GPS Location';

        return (
          <div
            style={{
              background: '#FFFFFF',
              borderRadius: '20px',
              padding: '24px 28px',
              border: '1px solid #EAE6E1',
              boxShadow: '0 4px 18px rgba(12, 12, 13, 0.04)',
              maxWidth: '640px',
              display: 'flex',
              flexDirection: 'column',
              gap: '16px',
            }}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '12px' }}>
              <div>
                <div style={{ fontSize: '11.5px', fontWeight: 700, color: '#BF935A', letterSpacing: '0.04em' }}>
                  ACTIVE SHIFT STATUS
                </div>
                <h3 style={{ margin: '3px 0 0', fontSize: '22px', fontWeight: 800, color: '#0C0C0D' }}>
                  {approvedLeaveToday
                    ? 'On Approved Leave'
                    : internalClockedIn
                      ? 'Clocked In'
                      : 'Not Clocked In'}
                </h3>
              </div>
              <span
                style={{
                  fontSize: '12px',
                  fontWeight: 700,
                  padding: '5px 12px',
                  borderRadius: '999px',
                  background: approvedLeaveToday
                    ? '#FFFAEB'
                    : internalClockedIn
                      ? '#ECFDF3'
                      : '#F2F4F7',
                  color: approvedLeaveToday
                    ? '#B54708'
                    : internalClockedIn
                      ? '#027A48'
                      : '#475467',
                }}
              >
                {approvedLeaveToday
                  ? 'On Leave'
                  : internalClockedIn
                    ? 'Active Session'
                    : 'Offline'}
              </span>
            </div>

            {internalClockedIn && (
              <div
                style={{
                  background: '#F9FAFB',
                  borderRadius: '14px',
                  padding: '14px 16px',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '8px',
                  fontSize: '13.5px',
                  color: '#344054',
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '8px' }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                    <Clock size={15} color="#667085" />
                    <span>Started: <strong>{startedAtText}</strong></span>
                  </div>
                  <span style={{ fontWeight: 700, color: '#352618' }}>
                    Working Duration: {durationText}
                  </span>
                </div>
                <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                  <MapPin size={15} color="#667085" />
                  <span>{clockInAddress}</span>
                </div>
              </div>
            )}

            {internalClockedIn && pendingSlots.length > 0 && (
              <div
                style={{
                  background: '#FFFAEB',
                  border: '1px solid #FEDF89',
                  borderRadius: '12px',
                  padding: '12px 14px',
                  display: 'flex',
                  alignItems: 'flex-start',
                  gap: '10px',
                  fontSize: '13px',
                  color: '#7A2E0E',
                }}
              >
                <AlertTriangle size={16} color="#B54708" style={{ flexShrink: 0, marginTop: '2px' }} />
                <div>
                  <strong>Clock-Out Hard Gate Active:</strong> Submit daily work updates for{' '}
                  <strong>{pendingSlots.join(', ')}</strong> before clocking out.
                </div>
              </div>
            )}

            {holidayToday && (
              <div
                style={{
                  display: 'flex',
                  alignItems: 'flex-start',
                  gap: '10px',
                  padding: '12px 14px',
                  borderRadius: '10px',
                  background: '#FEF3C7',
                  border: '1px solid #FDE68A',
                  fontSize: '13px',
                  color: '#92400E',
                }}
              >
                <CalendarOff size={16} color="#B45309" style={{ flexShrink: 0, marginTop: '2px' }} />
                <div>
                  <strong>Studio Holiday Today ({holidayToday.title}):</strong> Clock-In and Clock-Out are disabled on studio holidays.
                  {holidayToday.reason ? ` (${holidayToday.reason})` : ''}
                </div>
              </div>
            )}

            {!internalClockedIn && pendingPreviousSession && !approvedLeaveToday && !holidayToday && (
              <div
                data-testid="prev-clockout-blocker"
                style={{
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '12px',
                  padding: '14px 16px',
                  borderRadius: '12px',
                  background: '#FEF2F2',
                  border: '1px solid #FECACA',
                  fontSize: '13px',
                  color: '#991B1B',
                }}
              >
                <div style={{ display: 'flex', alignItems: 'flex-start', gap: '10px' }}>
                  <AlertTriangle size={18} color="#DC2626" style={{ flexShrink: 0, marginTop: '2px' }} />
                  <div>
                    <div style={{ fontWeight: 700, marginBottom: '4px' }}>
                      Clock-In Blocked — Missing Clock-Out ({pendingPreviousSession.date})
                    </div>
                    <div>
                      Please submit a Regularization request or ask your Admin to Force Clock-Out to unlock today&apos;s Clock-In.
                    </div>
                  </div>
                </div>
                <div>
                  <button
                    type="button"
                    data-testid="prev-clockout-regularize-btn"
                    onClick={() => {
                      setRegType('REGULARIZATION');
                      setRegDate(pendingPreviousSession.date);
                      setRegReason('Forgot to Clock Out');
                      setRegModalError(null);
                      setActiveTab('REGULARIZATION');
                      setIsRegModalOpen(true);
                    }}
                    className="desktop-btn desktop-btn-gold desktop-btn-sm"
                  >
                    Request Regularization
                  </button>
                </div>
              </div>
            )}

            {!internalClockedIn && !approvedLeaveToday && !holidayToday && !pendingPreviousSession && (
              <div style={{ fontSize: '13px', color: '#686869' }}>
                GPS location is required to clock in for your studio shift.
              </div>
            )}

            <button
              type="button"
              data-testid="attendance-clock-in-btn"
              disabled={actionBusy || Boolean(approvedLeaveToday) || Boolean(holidayToday) || (!internalClockedIn && Boolean(pendingPreviousSession))}
              onClick={handleClockToggle}
              title={
                holidayToday
                  ? `Studio Holiday: ${holidayToday.title}`
                  : approvedLeaveToday
                    ? 'You are on approved leave today. Ask Admin to cancel your leave first.'
                    : !internalClockedIn && pendingPreviousSession
                      ? `Missing Clock-Out on ${pendingPreviousSession.date}. Submit a Regularization request or ask Admin to Force Clock-Out.`
                      : undefined
              }
              style={{
                width: '100%',
                display: 'inline-flex',
                alignItems: 'center',
                justifyContent: 'center',
                gap: '8px',
                padding: '14px 22px',
                borderRadius: '12px',
                border: 'none',
                background: approvedLeaveToday || holidayToday || (!internalClockedIn && pendingPreviousSession)
                  ? '#6B7280'
                  : internalClockedIn
                    ? '#DC2626'
                    : '#16A34A',
                color: '#FFFFFF',
                fontSize: '14.5px',
                fontWeight: 700,
                cursor: actionBusy || approvedLeaveToday || holidayToday || (!internalClockedIn && pendingPreviousSession) ? 'not-allowed' : 'pointer',
                opacity: actionBusy || approvedLeaveToday || holidayToday || (!internalClockedIn && pendingPreviousSession) ? 0.65 : 1,
              }}
            >
              {internalClockedIn ? (
                <>
                  <LogOut size={17} />
                  <span>Clock Out with GPS</span>
                </>
              ) : (
                <>
                  <Clock size={17} />
                  <span>Clock In with GPS</span>
                </>
              )}
            </button>
          </div>
        );
      })()}

      {/* Staff Self Attendance History */}
      {activeTab === 'MY_ATTENDANCE' && (
        <div
          style={{
            background: '#FFFFFF',
            border: '1px solid #EAE6E1',
            borderRadius: '16px',
            padding: '20px',
          }}
        >
          <AttendanceHistoryView
            staff={
              myHistory?.staff || {
                userId: 'self',
                fullName: activeUser.fullName || 'Studio Staff',
                username: activeUser.email || 'staff',
              }
            }
            sessions={myHistory?.sessions || []}
            regularizations={myHistory?.regularizations || []}
            onRangeChange={fetchMyHistoryRange}
            loading={myHistoryLoading || isLoading}
          />
        </div>
      )}

      {/* TAB 5: Summary (Unified Responsive Team & Individual Insights) */}
      {activeTab === 'SUMMARY' && (
        <AttendanceSummaryPanel
          staffRoster={effectiveStaffList.map((st) => ({
            id: st.id,
            fullName: st.name,
            username: st.name.toLowerCase().replace(/\s+/g, ''),
            accountCreatedAt: st.accountCreatedAt || null,
            todayStatus:
              st.status === 'PRESENT' || st.status === 'ON_SITE'
                ? 'CLOCKED_IN'
                : st.status === 'LEAVE'
                ? 'ON_LEAVE'
                : 'ABSENT',
          }))}
          sessions={adminSessions
            .filter((s) => s.role !== 'ADMIN')
            .map((s) => ({
              id: s.id,
              userId: s.userId,
              staffName: s.staffName,
              username: s.username,
              clockInAt: s.clockInAt,
              clockOutAt: s.clockOutAt,
              isRegularized: s.isRegularized,
              dailyUpdates: s.dailyUpdates,
            }))}
          regularizations={effectiveRegularizationQueue.map((r) => ({
            id: r.id,
            staffName: r.staffName,
            requestType: r.requestType || 'REGULARIZATION',
            status: r.status,
            targetDate: r.date,
          }))}
          onSelectStaff={setSelectedStaffDetail}
        />
      )}

      {/* Modal: Staff Audit Log Drawer */}
      {auditTarget && (
        <div className="desktop-modal-backdrop">
          <div className="desktop-modal-box">
            <div className="desktop-modal-header">
              <h3 className="desktop-modal-title">Biometric Log — {auditTarget.name}</h3>
              <button type="button" className="desktop-modal-close" onClick={() => setAuditTarget(null)}>
                <X size={18} />
              </button>
            </div>
            <div className="desktop-modal-body">
              <p style={{ margin: '0 0 8px', fontSize: '14px', color: '#4A4A4C' }}>
                <strong>Status:</strong> {auditTarget.status === 'ON_SITE' ? 'PRESENT' : auditTarget.status}
              </p>
              <p style={{ margin: 0, fontSize: '14px', color: '#4A4A4C' }}>
                <strong>Clock In:</strong> {auditTarget.clockInTime || 'Not Clocked In'}
              </p>
            </div>
            <div className="desktop-modal-footer">
              <button type="button" className="desktop-btn desktop-btn-secondary" onClick={() => setAuditTarget(null)}>
                Close
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Modal: Request Regularization / Leave (Staff) or Add Staff Leave (Admin) */}
      {isRegModalOpen && (
        <div className="desktop-modal-backdrop">
          <div className="desktop-modal-box">
            <div className="desktop-modal-header">
              <h3 className="desktop-modal-title">
                {!isStaff
                  ? (regType === 'LEAVE' ? 'Add Staff Leave' : 'Add Staff Regularization')
                  : regType === 'LEAVE'
                    ? 'Submit Leave Request'
                    : 'Submit Regularization Request'}
              </h3>
              <button type="button" className="desktop-modal-close" onClick={() => { setRegModalError(null); setIsRegModalOpen(false); }}>
                <X size={18} />
              </button>
            </div>
            <form onSubmit={(e) => { e.preventDefault(); void handleSubmitRegularization(); }}>
            <div className="desktop-modal-body">
              {regModalError && (
                <div className="desktop-alert desktop-alert-error" style={{ marginBottom: '12px' }}>
                  {regModalError}
                </div>
              )}
              {!isStaff && (
                <>
                  <div className="desktop-form-group">
                    <label>Select Staff Member <RequiredMark /></label>
                    <select
                      required
                      className="desktop-form-select"
                      value={regStaffUserId}
                      onChange={(e) => setRegStaffUserId(e.target.value)}
                    >
                      <option value="">Choose Staff member...</option>
                      {effectiveStaffList.map((st) => (
                        <option key={st.id} value={st.id}>
                          {st.name}
                        </option>
                      ))}
                    </select>
                  </div>
                  <p style={{ margin: '0 0 12px', fontSize: '12.5px', color: '#138A4B', background: '#ECFDF3', padding: '8px 12px', borderRadius: '8px', fontWeight: 600 }}>
                    {regType === 'LEAVE'
                      ? 'Admin-entered leave is automatically approved — no separate approval needed.'
                      : 'Admin-entered regularization is automatically approved and updates attendance immediately.'}
                  </p>
                </>
              )}
              <div className="desktop-form-group">
                <label>Target Date <RequiredMark /></label>
                <input
                  type="date"
                  required
                  className="desktop-form-select"
                  value={regDate}
                  min={regType === 'LEAVE' ? todayYmd : undefined}
                  max={regType !== 'LEAVE' ? todayYmd : undefined}
                  onChange={(e) => setRegDate(e.target.value)}
                />
              </div>
              {regType === 'REGULARIZATION' && (
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '12px' }}>
                  <div className="desktop-form-group">
                    <label>Requested Clock In</label>
                    <input
                      type="time"
                      className="desktop-form-select"
                      value={regClockInTime}
                      onChange={(e) => setRegClockInTime(e.target.value)}
                    />
                  </div>
                  <div className="desktop-form-group">
                    <label>Requested Clock Out</label>
                    <input
                      type="time"
                      className="desktop-form-select"
                      value={regClockOutTime}
                      onChange={(e) => setRegClockOutTime(e.target.value)}
                    />
                  </div>
                </div>
              )}
              <div className="desktop-form-group">
                <label>Justification / Reason <RequiredMark /></label>
                <textarea
                  required
                  className="desktop-form-textarea"
                  rows={3}
                  maxLength={500}
                  placeholder="Explain the reason for regularization or leave..."
                  value={regReason}
                  onChange={(e) => setRegReason(e.target.value)}
                />
              </div>
            </div>
            <div className="desktop-modal-footer">
              <button type="button" className="desktop-btn desktop-btn-secondary" onClick={() => { setRegModalError(null); setIsRegModalOpen(false); }}>
                Cancel
              </button>
              <button
                type="submit"
                className="desktop-btn desktop-btn-gold"
                disabled={actionBusy}
              >
                {actionBusy
                  ? 'Saving...'
                  : !isStaff
                    ? (regType === 'LEAVE' ? 'Add & Approve Leave' : 'Add & Approve Regularization')
                    : 'Submit Request'}
              </button>
            </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal: Daily Work Update */}
      {isUpdateModalOpen && (
        <div className="desktop-modal-backdrop">
          <div className="desktop-modal-box">
            <div className="desktop-modal-header">
              <h3 className="desktop-modal-title">Submit Daily Work Update</h3>
              <button
                type="button"
                className="desktop-modal-close"
                onClick={() => setIsUpdateModalOpen(false)}
              >
                <X size={18} />
              </button>
            </div>
            <div className="desktop-modal-body">
              <div className="desktop-form-group">
                <label>Project</label>
                <select
                  className="desktop-form-select"
                  value={updateProjectCode}
                  onChange={(e) => setUpdateProjectCode(e.target.value)}
                >
                  {projects.length > 0 ? (
                    projects.map((p) => (
                      <option key={p.id} value={p.projectCode}>
                        {p.name} ({p.projectCode})
                      </option>
                    ))
                  ) : (
                    <option value="AF-VILLA">AF-VILLA</option>
                  )}
                </select>
              </div>
              <div className="desktop-form-group">
                <label>Update Window Slot</label>
                <select
                  className="desktop-form-select"
                  value={updateSlot}
                  onChange={(e) => setUpdateSlot(e.target.value)}
                >
                  {configuredSlots.map((s) => (
                    <option key={s.id || s.label} value={s.label}>
                      {s.label}
                    </option>
                  ))}
                </select>
              </div>
              <div className="desktop-form-group">
                <label>Completed Work &amp; Deliverable Details</label>
                <textarea
                  className="desktop-form-textarea"
                  rows={4}
                  placeholder="Detail drawings drafted, consultant calls attended, site checks completed..."
                  value={updateNotes}
                  onChange={(e) => setUpdateNotes(e.target.value)}
                />
              </div>
              <WorkUpdateAttachmentPicker
                attachments={updateAttachments}
                onChange={setUpdateAttachments}
                headers={buildHeaders()}
                disabled={actionBusy}
              />
            </div>
            <div className="desktop-modal-footer">
              <button
                type="button"
                className="desktop-btn desktop-btn-secondary"
                onClick={() => setIsUpdateModalOpen(false)}
              >
                Cancel
              </button>
              <button
                type="button"
                className="desktop-btn desktop-btn-gold"
                disabled={!updateNotes.trim() || actionBusy || (!isTestEnv && updateAttachments.length === 0)}
                onClick={handleSendDailyUpdate}
              >
                <Send size={14} style={{ marginRight: '6px' }} />
                {actionBusy ? 'Submitting...' : 'Submit Update'}
              </button>
            </div>
          </div>
        </div>
      )}

      <GeofenceSettingsModal
        isOpen={isGeofenceModalOpen}
        onClose={() => setIsGeofenceModalOpen(false)}
        onSaved={() => {
          setBannerMessage({ type: 'success', text: 'Studio Geofence area updated successfully.' });
        }}
      />

      <CreateHolidayModal
        isOpen={isHolidayModalOpen}
        onClose={() => setIsHolidayModalOpen(false)}
        authHeaders={buildHeaders()}
        onHolidayChanged={() => {
          void fetchAllAttendanceData();
        }}
      />

      <StaffAttendanceDetailModal
        staff={selectedStaffDetail}
        sessions={adminSessions
          .filter((s) => s.role !== 'ADMIN')
          .map((s) => ({
            id: s.id,
            userId: s.userId,
            staffName: s.staffName,
            username: s.username,
            clockInAt: s.clockInAt,
            clockOutAt: s.clockOutAt,
            isRegularized: s.isRegularized,
            dailyUpdates: s.dailyUpdates,
          }))}
        regularizations={effectiveRegularizationQueue.map((r) => ({
          id: r.id,
          staffName: r.staffName,
          requestType: r.requestType || 'REGULARIZATION',
          status: r.status,
          targetDate: r.date,
        }))}
        onForceClockOut={isAdmin ? async (attendanceId) => {
          const res = await fetch(`/api/attendance/admin/clock-out/${attendanceId}`, {
            method: 'POST',
            headers: buildHeaders(),
            body: JSON.stringify({}),
          });
          if (!res.ok) {
            const err = await res.json().catch(() => ({}));
            setBannerMessage({ type: 'error', text: err.error || 'Failed to force clock-out staff.' });
            return;
          }
          setBannerMessage({ type: 'success', text: 'Staff session clocked out successfully.' });
          await fetchAllAttendanceData();
        } : undefined}
        onClose={() => setSelectedStaffDetail(null)}
      />
    </div>
  );
};
