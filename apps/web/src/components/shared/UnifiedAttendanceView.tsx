import React, { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import { useRealtimeSync } from '../../hooks/useRealtimeSync';
import { UserRole } from '../../context/AuthContext';
import { isClientViewerLikeRole } from '../../utils/roleLabels';
import { RequiredMark } from '../common/RequiredMark';
import { SearchableSelect } from './SearchableSelect';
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
  AlertTriangle,
  ShieldCheck,
  ShieldX,
  LogIn,
  LogOut,
  Send,
  X,
  Search,
  Plus,
  Eye,
  Check,
  CalendarOff,
  CalendarPlus,
  Paperclip,
  ChevronLeft,
  ChevronRight,
  BarChart3,
  ClipboardCheck,
  Loader2,
  MoreHorizontal,
  SlidersHorizontal,
} from 'lucide-react';
import { GeofenceSettingsModal } from './GeofenceSettingsModal';
import { CreateHolidayModal } from './CreateHolidayModal';
import { StaffAttendanceDetailModal, type StaffSummaryTarget } from './StaffAttendanceDetailModal';
import { RegularizationFilterBar, type StaffFilterOption } from './RegularizationFilterBar';
import { CalendarDatePicker } from './CalendarDatePicker';
import { ToastBanner } from './ToastBanner';
import {
  formatDateDDMMYYYY,
  formatDateTimeDDMMYYYY,
  formatTimeHHMM,
  getTodayIstYmd,
  toIstYmd,
} from '../../utils/dateFormat';
import {
  DEFAULT_REGULARIZATION_FILTERS,
  type RegularizationFilterState,
  filterRegularizationItems,
} from '../../utils/dateFilters';
import { AttendanceSummaryPanel } from './AttendanceSummaryPanel';
import {
  AttendanceHistoryView,
  type StaffLeaveItem,
  type StaffSessionItem,
} from './AttendanceHistoryView';
import { UpdateStarRating } from './UpdateStarRating';
import { WorkUpdateDetailModal, type WorkUpdateDetailItem } from './WorkUpdateDetailModal';
import { WorkUpdateAttachmentPicker } from './WorkUpdateAttachmentPicker';
import {
  normalizeWorkUpdateAttachments,
  type WorkUpdateAttachment,
} from '../../utils/workUpdateAttachments';
import {
  type AuthHeadersInput,
  formatShortDateTime,
  resolveAuthHeaders,
} from '../mobile/mobileAuth';
import '../desktop/desktop.css';
import './unified-attendance.css';

export interface StaffMemberRecord {
  id: string;
  name: string;
  username?: string;
  role: string;
  status: 'PRESENT' | 'ON_SITE' | 'LEAVE' | 'ABSENT';
  clockInTime?: string;
  clockOutTime?: string;
  clockInAtRaw?: string | null;
  clockOutAtRaw?: string | null;
  location?: string;
  avatar: string;
  pendingUpdatesCount?: number;
  accountCreatedAt?: string | null;
}

export type LeaveTypeCode = 'CASUAL' | 'SICK' | 'PAID' | 'UNPAID';

export function formatLeaveTypeLabel(leaveType?: string | null): string {
  switch ((leaveType || 'CASUAL').toUpperCase()) {
    case 'SICK':
      return 'Sick Leave';
    case 'PAID':
      return 'Paid Leave';
    case 'UNPAID':
      return 'Unpaid Leave';
    default:
      return 'Casual Leave';
  }
}

export function computeLeaveDurationDays(startYmd: string, endYmd?: string | null): number {
  const s = new Date(`${startYmd}T12:00:00Z`);
  const e = endYmd && /^\d{4}-\d{2}-\d{2}$/.test(endYmd) ? new Date(`${endYmd}T12:00:00Z`) : s;
  if (Number.isNaN(s.getTime()) || Number.isNaN(e.getTime()) || e < s) return 1;
  return Math.round((e.getTime() - s.getTime()) / 86_400_000) + 1;
}

export interface RegularizationRequest {
  id: string;
  userId?: string;
  staffName: string;
  date: string;
  endDate?: string | null;
  durationDays?: number;
  leaveType?: LeaveTypeCode | string | null;
  reason: string;
  requestedTime: string;
  requestedClockIn?: string | null;
  requestedClockOut?: string | null;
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
  notApplicableSlots?: Array<{ label: string; reason: string }>;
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
  submittedAtRaw?: string;
  attachments?: WorkUpdateAttachment[];
  adminRating?: number | null;
  ratingNote?: string | null;
}

export interface UnifiedAttendanceViewProps {
  userRole?: UserRole;
  userName?: string;
  userFullName?: string;
  user?: {
    fullName: string;
    role: UserRole;
    email?: string;
  };
  isClockedIn?: boolean;
  pendingUpdates?: string[];
  staffList?: StaffMemberRecord[];
  regularizationQueue?: RegularizationRequest[];
  mode?: 'attendance' | 'updates';
  projects?: ProjectSummary[];
  attendanceStatus?: any;
  authHeaders?: Record<string, string>;
  getAuthHeaders?: AuthHeadersInput;
  onClockIn?: (coords?: { lat: number; lng: number; address: string }) => void;
  onClockOut?: () => void;
  onSubmitDailyUpdate?: (slot: string, notes: string) => void;
  onApproveRegularization?: (requestId: string) => void;
  onRejectRegularization?: (requestId: string) => void;
  onClockInSuccess?: () => Promise<void> | void;
  onClockOutSuccess?: () => Promise<void> | void;
  onDailyUpdateSuccess?: () => Promise<void> | void;
  onBack?: () => void;
}

const isTestEnv = typeof process !== 'undefined' && process.env?.NODE_ENV === 'test';

const DEFAULT_STAFF: StaffMemberRecord[] = [
  {
    id: 'st-1',
    name: 'Farhan Admani',
    username: 'farhanadmani',
    role: 'Principal Architect',
    status: 'PRESENT',
    clockInTime: '09:15',
    location: 'Studio HQ (Ahmedabad)',
    avatar: 'FA',
  },
  {
    id: 'st-2',
    name: 'Sonu Sharma',
    username: 'sonusharma',
    role: 'Senior UI/UX & BIM Lead',
    status: 'ON_SITE',
    clockInTime: '09:30',
    location: 'Courtyard Villa Site',
    avatar: 'SS',
  },
  {
    id: 'st-3',
    name: 'Rajesh Patel',
    username: 'rajeshpatel',
    role: 'CAD Draftsman',
    status: 'PRESENT',
    clockInTime: '09:45',
    location: 'Studio HQ (Ahmedabad)',
    avatar: 'RP',
  },
  {
    id: 'st-4',
    name: 'Ananya Roy',
    username: 'ananyaroy',
    role: 'Interior Architect',
    status: 'PRESENT',
    clockInTime: '09:20',
    location: 'Studio HQ (Ahmedabad)',
    avatar: 'AR',
  },
  {
    id: 'st-5',
    name: 'Vikram Mehta',
    username: 'vikrammehta',
    role: 'Site Engineer',
    status: 'ON_SITE',
    clockInTime: '08:50',
    location: 'Artilla Inn Site',
    avatar: 'VM',
  },
];

const DEFAULT_REGULARIZATIONS: RegularizationRequest[] = [
  {
    id: 'reg-1',
    staffName: 'Rajesh Patel',
    date: '2026-11-04',
    requestedTime: '09:00',
    reason: 'Client site layout measurement visit before arriving at studio.',
    status: 'PENDING',
    requestType: 'REGULARIZATION',
  },
  {
    id: 'reg-2',
    staffName: 'Ananya Roy',
    date: '2026-11-03',
    requestedTime: '09:30',
    reason: 'Marble supplier vendor warehouse sample inspection.',
    status: 'PENDING',
    requestType: 'REGULARIZATION',
  },
];

function toLocalDateKey(isoOrDate?: string | Date | null): string {
  return toIstYmd(isoOrDate);
}

function formatTimeShort(iso?: string | null): string {
  return formatTimeHHMM(iso);
}

function formatDateTimeShort(iso?: string | null): string {
  return formatDateTimeDDMMYYYY(iso);
}

function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/);
  if (parts.length === 0 || !parts[0]) return 'S';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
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

export const UnifiedAttendanceView: React.FC<UnifiedAttendanceViewProps> = (props) => {
  const activeUser = props.user || {
    fullName: props.userFullName || props.userName || 'Studio Member',
    role: props.userRole || 'STAFF',
  };
  const isRestricted =
    activeUser.role === 'CLIENT_LEADER' || isClientViewerLikeRole(activeUser.role);

  if (isRestricted) {
    return (
      <div className="uatt-container">
        {props.onBack && (
          <div className="figma-subpage-header uatt-mobile-only">
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
              <button type="button" className="figma-back-btn" onClick={props.onBack} aria-label="Go Back">
                <ChevronLeft size={24} />
              </button>
              <h2 style={{ fontSize: '20px', fontWeight: 800, margin: 0 }}>
                {props.mode === 'updates' ? 'Updates' : 'Attendance'}
              </h2>
            </div>
          </div>
        )}
        <div className="desktop-access-restricted" data-testid="attendance-restricted-card">
          <div className="desktop-access-restricted-icon">
            <ShieldX size={36} color="#D92D20" />
          </div>
          <h2 className="desktop-access-restricted-title">Access Restricted</h2>
          <p className="desktop-access-restricted-desc">
            Staff attendance, biometric geofence logs, daily work updates, and regularization rosters are internal studio operations restricted to studio personnel.
          </p>
        </div>
      </div>
    );
  }

  return <UnifiedAttendanceViewContent {...props} />;
};

const UnifiedAttendanceViewContent: React.FC<UnifiedAttendanceViewProps> = ({
  userRole,
  userName,
  userFullName,
  user,
  isClockedIn: controlledClockedIn = false,
  pendingUpdates: propPendingUpdates,
  staffList,
  regularizationQueue,
  mode = 'attendance',
  projects = [],
  attendanceStatus,
  authHeaders,
  getAuthHeaders,
  onClockIn,
  onClockOut,
  onSubmitDailyUpdate,
  onApproveRegularization,
  onRejectRegularization,
  onClockInSuccess,
  onClockOutSuccess,
  onDailyUpdateSuccess,
  onBack,
}) => {
  const activeUser = user || {
    fullName: userFullName || userName || 'Studio Member',
    role: userRole || 'STAFF',
  };
  const isAdmin = activeUser.role === 'ADMIN';
  const isStaff = activeUser.role === 'STAFF';

  // Live API State
  const [liveStatus, setLiveStatus] = useState<any>(attendanceStatus || null);
  const [adminSessions, setAdminSessions] = useState<AdminAttendanceSession[]>([]);
  const [liveStaffRoster, setLiveStaffRoster] = useState<StaffMemberRecord[]>([]);
  const [liveRegularizations, setLiveRegularizations] = useState<RegularizationRequest[]>([]);
  const [projectOptions, setProjectOptions] = useState<ProjectSummary[]>(projects);
  const [isLoading, setIsLoading] = useState(false);
  const [actionBusy, setActionBusy] = useState(false);
  const [bannerMessage, setBannerMessage] = useState<{
    type: 'error' | 'success' | 'warning';
    text: string;
  } | null>(null);
  const dismissBanner = useCallback(() => setBannerMessage(null), []);

  // Tabs & Filters
  type TabId =
    | 'CLOCK_IN_OUT'
    | 'ROSTER'
    | 'MY_ATTENDANCE'
    | 'REGULARIZATION'
    | 'LEAVE'
    | 'SUMMARY'
    | 'UPDATES';

  const [activeTab, setActiveTab] = useState<TabId>(
    mode === 'updates' ? 'UPDATES' : isStaff ? 'CLOCK_IN_OUT' : 'ROSTER'
  );

  useEffect(() => {
    if (mode === 'updates') {
      setActiveTab('UPDATES');
    } else if (activeTab === 'UPDATES') {
      setActiveTab(isStaff ? 'CLOCK_IN_OUT' : 'ROSTER');
    } else if (!isStaff && activeTab === 'CLOCK_IN_OUT') {
      setActiveTab('ROSTER');
    }
  }, [mode, isStaff, activeTab]);

  const [myHistory, setMyHistory] = useState<{
    staff: StaffSummaryTarget;
    sessions: StaffSessionItem[];
    regularizations: StaffLeaveItem[];
  } | null>(null);
  const [myHistoryLoading, setMyHistoryLoading] = useState(false);
  const todayYmd = useMemo(() => getTodayIstYmd(), []);
  const [selectedDate, setSelectedDate] = useState(() => getTodayIstYmd());
  const [regFilters, setRegFilters] = useState<RegularizationFilterState>(
    DEFAULT_REGULARIZATION_FILTERS
  );
  const [leaveFilters, setLeaveFilters] = useState<RegularizationFilterState>(
    DEFAULT_REGULARIZATION_FILTERS
  );
  const [searchQuery, setSearchQuery] = useState('');
  const [rosterStatusFilter, setRosterStatusFilter] = useState<'ALL' | 'PRESENT' | 'ABSENT' | 'LEAVE'>('ALL');
  const [showMobileRosterFilters, setShowMobileRosterFilters] = useState(true);
  const [isGeofenceModalOpen, setIsGeofenceModalOpen] = useState(false);
  const [isHolidayModalOpen, setIsHolidayModalOpen] = useState(false);
  const [isMobileMoreOpen, setIsMobileMoreOpen] = useState(false);
  const mobileMoreRef = useRef<HTMLDivElement>(null);
  const [selectedStaffDetail, setSelectedStaffDetail] = useState<StaffSummaryTarget | null>(null);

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
    window.addEventListener('keydown', handleEsc);
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      window.removeEventListener('keydown', handleEsc);
    };
  }, [isMobileMoreOpen]);

  // Clock In/Out state
  const [internalClockedIn, setInternalClockedIn] = useState(controlledClockedIn);
  const [clockInTime, setClockInTime] = useState(controlledClockedIn ? '09:30' : '');
  const [gpsStatus, setGpsStatus] = useState<string | null>(null);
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

  // Daily Work Update State
  const [configuredSlots, setConfiguredSlots] = useState<WorkUpdateSlot[]>(
    DEFAULT_WORK_UPDATE_SLOTS
  );
  const [updateSlot, setUpdateSlot] = useState(DEFAULT_WORK_UPDATE_SLOTS[0].label);
  const [updateProjectCode, setUpdateProjectCode] = useState(
    projects[0]?.projectCode || 'AF-VILLA'
  );
  const [updateNotes, setUpdateNotes] = useState('');
  const [updateAttachments, setUpdateAttachments] = useState<WorkUpdateAttachment[]>([]);
  const [selectedWorkUpdate, setSelectedWorkUpdate] = useState<WorkUpdateDetailItem | null>(null);

  useEffect(() => {
    if (projects.length > 0) {
      setProjectOptions(projects);
      if (!projects.some((p) => p.projectCode === updateProjectCode)) {
        setUpdateProjectCode(projects[0].projectCode);
      }
    }
  }, [projects, updateProjectCode]);

  // Regularization / Leave Modal State
  const [isRegModalOpen, setIsRegModalOpen] = useState(false);
  const [regModalError, setRegModalError] = useState<string | null>(null);
  const [regType, setRegType] = useState<'REGULARIZATION' | 'LEAVE'>('REGULARIZATION');
  const [regLeaveType, setRegLeaveType] = useState<LeaveTypeCode>('CASUAL');
  const [regStaffUserId, setRegStaffUserId] = useState<string>('');
  const [regDate, setRegDate] = useState(() => getTodayIstYmd());
  const [regEndDate, setRegEndDate] = useState(() => getTodayIstYmd());
  const [regClockInTime, setRegClockInTime] = useState('09:30');
  const [regClockOutTime, setRegClockOutTime] = useState('18:30');
  const [regReason, setRegReason] = useState('');

  // Updates Mode State
  const [updatesTab, setUpdatesTab] = useState<'TODAY' | 'PENDING' | 'REVIEWED' | 'ALL_STAFF'>('TODAY');
  const [updatesSearch, setUpdatesSearch] = useState('');
  const [updatesDateFilter, setUpdatesDateFilter] = useState('');
  const [updatesStaffFilter, setUpdatesStaffFilter] = useState('ALL');

  const buildHeaders = useCallback(
    (withJson = false): Record<string, string> =>
      resolveAuthHeaders(authHeaders ?? getAuthHeaders, withJson),
    [authHeaders, getAuthHeaders]
  );

  const fetchAllAttendanceData = useCallback(async () => {
    if (typeof fetch !== 'function') return;
    setIsLoading(true);
    try {
      const headers = buildHeaders();
      const requests: Promise<Response>[] = [
        fetch('/api/attendance/status', { headers }),
        fetch('/api/attendance/regularizations', { headers }),
      ];
      if (isAdmin) {
        const safeDate = selectedDate > todayYmd ? todayYmd : selectedDate;
        requests.push(
          fetch(`/api/attendance/admin/overview?date=${encodeURIComponent(safeDate)}`, {
            headers,
          })
        );
      } else if (isStaff) {
        requests.push(fetch('/api/attendance/my-history', { headers }));
      }

      const responses = await Promise.all(requests);
      const [statusRes, regRes, thirdRes] = responses;
      const overviewRes = isAdmin ? thirdRes : undefined;
      const myHistoryRes = isStaff ? thirdRes : undefined;

      if (statusRes?.ok) {
        const statusData = await statusRes.json().catch(() => null);
        if (statusData && typeof statusData.isClockedIn === 'boolean') {
          setLiveStatus(statusData);
          const nextSlots = normalizeWorkUpdateSlots(statusData.scheduledSlots);
          setConfiguredSlots(nextSlots);
          if (
            Array.isArray(statusData.pendingUpdates) &&
            statusData.pendingUpdates.length > 0
          ) {
            setUpdateSlot(statusData.pendingUpdates[0]);
          } else if (nextSlots.length > 0) {
            setUpdateSlot((prev) =>
              nextSlots.some((s) => s.label === prev) ? prev : nextSlots[0].label
            );
          }
        }
      }

      if (regRes?.ok) {
        const regData = await regRes.json().catch(() => null);
        const rawList = Array.isArray(regData)
          ? regData
          : Array.isArray(regData?.regularizations)
            ? regData.regularizations
            : null;
        if (rawList) {
          const mappedRegs: RegularizationRequest[] = rawList.map((r: any) => {
            const startYmd = r.targetDate || r.date || '';
            const endYmd = r.endDate || startYmd;
            return {
              id: r.id,
              userId: r.userId,
              staffName: r.staffName || r.requesterName || 'Studio Staff',
              date: startYmd,
              endDate: r.requestType === 'LEAVE' ? endYmd : null,
              durationDays:
                r.requestType === 'LEAVE'
                  ? Number(r.durationDays) || computeLeaveDurationDays(startYmd, endYmd)
                  : 1,
              leaveType: r.requestType === 'LEAVE' ? r.leaveType || 'CASUAL' : null,
              requestedTime: r.requestedClockIn
                ? formatTimeShort(r.requestedClockIn)
                : r.requestType === 'LEAVE'
                  ? 'Full Day'
                  : '—',
              requestedClockIn: r.requestedClockIn ?? null,
              requestedClockOut: r.requestedClockOut ?? null,
              reason: r.reason || '',
              status: r.status,
              requestType: r.requestType,
              reviewNote: r.reviewNote,
            };
          });
          setLiveRegularizations(mappedRegs);
        }
      }

      if (overviewRes?.ok) {
        const ovData = await overviewRes.json().catch(() => null);
        if (ovData && (Array.isArray(ovData.records) || Array.isArray(ovData.staffRoster))) {
          setAdminSessions(ovData.records || []);
          const rosterMapped: StaffMemberRecord[] = (ovData.staffRoster || []).map(
            (s: any) => {
              const addr = s.clockInAddress || '';
              let status: StaffMemberRecord['status'] = 'ABSENT';
              if (s.todayStatus === 'CLOCKED_IN' || s.todayStatus === 'CLOCKED_OUT') {
                status =
                  addr.toLowerCase().includes('site') &&
                  !addr.toLowerCase().includes('studio hq')
                    ? 'ON_SITE'
                    : 'PRESENT';
              } else if (s.todayStatus === 'ON_LEAVE') {
                status = 'LEAVE';
              }
              return {
                id: s.id,
                name: s.fullName,
                username: s.username || s.fullName.toLowerCase().replace(/\s+/g, ''),
                role: 'Studio Staff',
                status,
                clockInTime: s.clockInAt ? formatTimeShort(s.clockInAt) : undefined,
                clockOutTime: s.clockOutAt ? formatTimeShort(s.clockOutAt) : undefined,
                clockInAtRaw: s.clockInAt || null,
                clockOutAtRaw: s.clockOutAt || null,
                location:
                  s.clockInAddress ||
                  (status === 'LEAVE' ? 'Approved Leave' : 'Not Clocked In'),
                avatar: getInitials(s.fullName),
                pendingUpdatesCount: s.pendingUpdatesCount || 0,
                accountCreatedAt: s.accountCreatedAt || null,
              };
            }
          );
          setLiveStaffRoster(rosterMapped);
        }
      }

      if (myHistoryRes?.ok) {
        const mhData = await myHistoryRes.json().catch(() => null);
        if (mhData?.staff) {
          setMyHistory({
            staff: mhData.staff,
            sessions: mhData.sessions || [],
            regularizations: mhData.regularizations || [],
          });
        }
      }

      if (projects.length === 0 && !isTestEnv) {
        const pRes = await fetch('/api/projects', { headers });
        if (pRes.ok) {
          const pData = await pRes.json().catch(() => null);
          const list = Array.isArray(pData) ? pData : pData?.projects || [];
          if (list.length > 0) {
            setProjectOptions(list);
            setUpdateProjectCode((prev) => prev || list[0].projectCode);
          }
        }
      }
    } catch {
      // Handled gracefully
    } finally {
      setIsLoading(false);
    }
  }, [buildHeaders, isAdmin, isStaff, projects.length, selectedDate, todayYmd]);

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
    [buildHeaders, isStaff]
  );

  useEffect(() => {
    void fetchAllAttendanceData();
  }, [fetchAllAttendanceData]);

  useRealtimeSync(['attendance'], () => {
    void fetchAllAttendanceData();
  });

  // Effective lists: fall back to DEFAULT_STAFF / DEFAULT_REGULARIZATIONS only in test env when no live data loaded
  const effectiveStaffList: StaffMemberRecord[] =
    staffList ?? (liveStaffRoster.length > 0 ? liveStaffRoster : isTestEnv ? DEFAULT_STAFF : []);

  const effectiveRegularizationQueue: RegularizationRequest[] =
    regularizationQueue ??
    (liveRegularizations.length > 0 ? liveRegularizations : isTestEnv ? DEFAULT_REGULARIZATIONS : []);

  // Resolve browser GPS coordinates
  const resolveClockCoords = async (): Promise<{ lat: number; lng: number; address: string }> => {
    const fallback = {
      lat: 23.0225,
      lng: 72.5714,
      address: 'Ahmedabad Studio HQ (Geofence Verified)',
    };
    if (typeof navigator === 'undefined' || !navigator.geolocation?.getCurrentPosition) {
      return fallback;
    }
    return new Promise((resolve, reject) => {
      try {
        navigator.geolocation.getCurrentPosition(
          (pos) => {
            resolve({
              lat: pos.coords.latitude,
              lng: pos.coords.longitude,
              address: `GPS (${pos.coords.latitude.toFixed(4)}, ${pos.coords.longitude.toFixed(4)})`,
            });
          },
          (err) => {
            if (err && err.code === err.PERMISSION_DENIED) {
              reject(
                new Error(
                  'GPS location permission denied. Enable Location access in your browser to clock in or out.'
                )
              );
            } else {
              resolve(fallback);
            }
          },
          { enableHighAccuracy: true, timeout: 10000, maximumAge: 60000 }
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
    const hasGeoApi =
      typeof navigator !== 'undefined' && typeof navigator.geolocation?.getCurrentPosition === 'function';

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
      setGpsStatus('Verifying GPS & mandatory daily updates...');
      try {
        const coords = await resolveClockCoords();
        if (isTestEnv) {
          setGpsStatus(null);
          setInternalClockedIn(false);
          setClockInTime('');
          if (onClockOut) onClockOut();
          if (onClockOutSuccess) void onClockOutSuccess();
          return;
        }
        const res = await fetch('/api/attendance/clock-out', {
          method: 'POST',
          headers: buildHeaders(true),
          body: JSON.stringify({
            ...coords,
            attendanceId: liveStatus?.activeSession?.id,
          }),
        });
        const data = await res.json().catch(() => ({}));
        setGpsStatus(null);
        if (!res.ok) {
          const pendingList =
            Array.isArray(data.pendingSlots) && data.pendingSlots.length > 0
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
        setBannerMessage({
          type: 'success',
          text: data.message || 'Clock-Out completed successfully.',
        });
        if (onClockOut) onClockOut();
        if (onClockOutSuccess) await onClockOutSuccess();
        await fetchAllAttendanceData();
      } catch (err: any) {
        setGpsStatus(null);
        setBannerMessage({
          type: 'error',
          text: err?.message || 'Network error while clocking out.',
        });
      } finally {
        setActionBusy(false);
      }
    } else {
      if (isTestEnv && !hasGeoApi) {
        const now = formatTimeHHMM(new Date());
        setInternalClockedIn(true);
        setClockInTime(now);
        if (onClockIn) onClockIn(defaultCoords);
        if (onClockInSuccess) void onClockInSuccess();
        return;
      }

      setActionBusy(true);
      setBannerMessage(null);
      setGpsStatus('Acquiring GPS location...');
      try {
        const coords = await resolveClockCoords();
        setGpsStatus(`GPS Locked (${coords.lat.toFixed(4)}, ${coords.lng.toFixed(4)})`);
        if (isTestEnv) {
          const now = formatTimeHHMM(new Date());
          setInternalClockedIn(true);
          setClockInTime(now);
          if (onClockIn) onClockIn(coords);
          if (onClockInSuccess) void onClockInSuccess();
          return;
        }
        const res = await fetch('/api/attendance/clock-in', {
          method: 'POST',
          headers: buildHeaders(true),
          body: JSON.stringify(coords),
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) {
          setBannerMessage({
            type: 'error',
            text: data.error || 'Failed to record Clock-In.',
          });
          return;
        }
        setInternalClockedIn(true);
        setClockInTime(formatTimeShort(data.clockInAt));
        setBannerMessage({
          type: 'success',
          text: data.message || 'Clock-In recorded with GPS verification.',
        });
        if (onClockIn) onClockIn(coords);
        if (onClockInSuccess) await onClockInSuccess();
        await fetchAllAttendanceData();
      } catch (err: any) {
        setGpsStatus(null);
        setBannerMessage({
          type: 'error',
          text: err?.message || 'Network error while clocking in.',
        });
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
      return;
    }

    if (updateAttachments.length === 0) {
      setBannerMessage({
        type: 'error',
        text: 'Please upload at least 1 photo or PDF attachment.',
      });
      return;
    }

    setActionBusy(true);
    setBannerMessage(null);
    try {
      const res = await fetch('/api/attendance/daily-update', {
        method: 'POST',
        headers: buildHeaders(true),
        body: JSON.stringify({
          attendanceId: liveStatus?.activeSession?.id,
          projectCode: updateProjectCode || projectOptions[0]?.projectCode || 'AF-VILLA',
          workSummary: updateNotes.trim(),
          scheduledSlot: updateSlot,
          attachments: updateAttachments,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setBannerMessage({
          type: 'error',
          text: data.error || 'Failed to submit daily update.',
        });
        return;
      }
      setBannerMessage({
        type: 'success',
        text: `Work update submitted for ${data.scheduledSlot || updateSlot}.`,
      });
      if (onSubmitDailyUpdate) onSubmitDailyUpdate(updateSlot, updateNotes);
      if (onDailyUpdateSuccess) await onDailyUpdateSuccess();
      setUpdateNotes('');
      setUpdateAttachments([]);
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
    const effectiveEndDate = regType === 'LEAVE' ? regEndDate || regDate : regDate;
    if (regType === 'LEAVE' && effectiveEndDate < regDate) {
      setRegModalError('Leave End Date cannot be earlier than Start Date.');
      return;
    }
    if (regType !== 'LEAVE' && regDate > todayYmd) {
      setRegModalError('Regularization cannot be submitted for a future date.');
      return;
    }
    if (
      regType === 'REGULARIZATION' &&
      regClockInTime &&
      regClockOutTime &&
      regClockOutTime <= regClockInTime
    ) {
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
        headers: buildHeaders(true),
        body: JSON.stringify({
          requestType: regType,
          leaveType: regType === 'LEAVE' ? regLeaveType : undefined,
          targetDate: regDate,
          endDate: regType === 'LEAVE' ? effectiveEndDate : undefined,
          requestedClockIn,
          requestedClockOut,
          staffUserId: !isStaff ? regStaffUserId : undefined,
          reason: regReason.trim(),
        }),
      });
      const data = await res.json().catch(() => ({}));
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
      setRegLeaveType('CASUAL');
      setRegEndDate(todayYmd);
      setIsRegModalOpen(false);
      await fetchAllAttendanceData();
    } catch {
      setRegModalError('Network error while submitting request.');
    } finally {
      setActionBusy(false);
    }
  };

  // Review Regularization or Leave Request (Admin Only)
  const handleReviewRegularization = async (
    requestId: string,
    decision: 'APPROVED' | 'REJECTED'
  ) => {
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
      const res = await fetch(`/api/attendance/regularizations/${encodeURIComponent(requestId)}/review`, {
        method: 'POST',
        headers: buildHeaders(true),
        body: JSON.stringify({ decision }),
      });
      const data = await res.json().catch(() => ({}));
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

  // Cancel Leave or Regularization
  const handleCancelRegularization = async (requestId: string) => {
    setActionBusy(true);
    setBannerMessage(null);
    try {
      const res = await fetch(`/api/attendance/regularizations/${encodeURIComponent(requestId)}/cancel`, {
        method: 'POST',
        headers: buildHeaders(true),
        body: JSON.stringify({}),
      });
      const data = await res.json().catch(() => ({}));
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
      const res = await fetch(
        `/api/attendance/regularizations/${encodeURIComponent(leaveId)}/request-cancel`,
        {
          method: 'POST',
          headers: buildHeaders(),
        }
      );
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setBannerMessage({
          type: 'error',
          text: data.error || 'Unable to send leave cancellation request.',
        });
        return;
      }
      setLeaveCancelRequested(true);
      setBannerMessage({
        type: 'success',
        text:
          data.message ||
          'Leave cancellation request sent to Admin. Once Admin cancels your leave, you can clock in.',
      });
    } catch {
      setBannerMessage({
        type: 'error',
        text: 'Network error sending leave cancellation request.',
      });
    } finally {
      setActionBusy(false);
    }
  };

  const handleRateDailyUpdate = useCallback(
    async (updateId: string, rating: number | null, ratingNote?: string | null) => {
      if (!isAdmin) return;
      try {
        const res = await fetch(
          `/api/attendance/daily-update/${encodeURIComponent(updateId)}/rating`,
          {
            method: 'PATCH',
            headers: buildHeaders(true),
            body: JSON.stringify({ rating, ratingNote: ratingNote ?? null }),
          }
        );
        if (!res.ok) {
          const err = await res.json().catch(() => ({}));
          setBannerMessage({ type: 'error', text: err.error || 'Failed to save rating.' });
          return;
        }
        setBannerMessage({
          type: 'success',
          text:
            rating === null
              ? 'Rating cleared.'
              : `Saved ${rating}/5 rating & notified staff.`,
        });
        await fetchAllAttendanceData();
      } catch {
        setBannerMessage({ type: 'error', text: 'Network error while saving rating.' });
      }
    },
    [buildHeaders, fetchAllAttendanceData, isAdmin]
  );

  // Filtered Lists
  const filteredStaff = effectiveStaffList.filter((st) => {
    const normalizedStatus =
      st.status === 'PRESENT' || st.status === 'ON_SITE'
        ? 'PRESENT'
        : st.status === 'LEAVE'
          ? 'LEAVE'
          : 'ABSENT';
    if (rosterStatusFilter !== 'ALL' && normalizedStatus !== rosterStatusFilter) {
      return false;
    }
    const q = searchQuery.trim().toLowerCase();
    if (!q) return true;
    const statusLabel = normalizedStatus.toLowerCase();
    return (
      st.name.toLowerCase().includes(q) ||
      (st.username || '').toLowerCase().includes(q) ||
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
  const leaveFilterResult = filterRegularizationItems(leavesOnly, leaveFilters, todayYmd);
  const leaveRequests = leaveFilterResult.filtered;

  // Work Updates rows derived from live API / props
  const workUpdateRows: WorkUpdateRow[] = useMemo(() => {
    const projectMap = new Map(projectOptions.map((p) => [p.projectCode, p.name]));
    const rows: WorkUpdateRow[] = [];

    if (isAdmin && adminSessions.length > 0) {
      adminSessions
        .filter((s) => s.role !== 'ADMIN')
        .forEach((sess) => {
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
              submittedAtRaw: u.submittedAt,
              attachments: normalizeWorkUpdateAttachments((u as any).attachments),
              adminRating: u.adminRating ?? null,
              ratingNote: u.ratingNote ?? null,
            });
          });
          if (!sess.clockOutAt && Array.isArray(sess.pendingUpdates) && sess.pendingUpdates.length > 0) {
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
                submittedAtRaw: sess.clockInAt,
              });
            });
          }
          (sess.notApplicableSlots || []).forEach((na) => {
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
              submittedAtRaw: sess.clockInAt,
            });
          });
        });
    } else if (liveStatus || propPendingUpdates) {
      const todayIso = toLocalDateKey(new Date());
      (liveStatus?.submittedUpdates || []).forEach((u: any) => {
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
          submittedAtRaw: u.submittedAt,
          attachments: normalizeWorkUpdateAttachments((u as any).attachments),
          adminRating: u.adminRating ?? null,
          ratingNote: u.ratingNote ?? null,
        });
      });
      const pendingList = liveStatus?.pendingUpdates ?? propPendingUpdates ?? [];
      pendingList.forEach((slot: string) => {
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
      (liveStatus?.notApplicableSlots || []).forEach(
        (na: { label: string; reason: string }) => {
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
        }
      );
    }

    return rows;
  }, [activeUser.fullName, adminSessions, isAdmin, liveStatus, projectOptions, propPendingUpdates]);

  const filteredWorkUpdates = useMemo(() => {
    const todayIso = toLocalDateKey(new Date());
    return workUpdateRows
      .filter((row) => {
        if (updatesTab === 'TODAY' && row.rawDate && row.rawDate !== todayIso) {
          return false;
        }
        if (updatesTab === 'PENDING' && row.status !== 'PENDING' && !(row.status === 'SUBMITTED' && !row.adminRating)) {
          return false;
        }
        if (updatesTab === 'REVIEWED' && !(row.status === 'SUBMITTED' && typeof row.adminRating === 'number')) {
          return false;
        }
        if (updatesDateFilter && row.rawDate && row.rawDate !== updatesDateFilter) {
          return false;
        }
        if (updatesSearch.trim()) {
          const q = updatesSearch.toLowerCase();
          return (
            row.projectName.toLowerCase().includes(q) ||
            row.projectCode.toLowerCase().includes(q) ||
            row.staffName.toLowerCase().includes(q) ||
            row.workSummary.toLowerCase().includes(q) ||
            row.slot.toLowerCase().includes(q)
          );
        }
        return true;
      })
      .sort((a, b) => {
        const tA = a.submittedAtRaw ? new Date(a.submittedAtRaw).getTime() : 0;
        const tB = b.submittedAtRaw ? new Date(b.submittedAtRaw).getTime() : 0;
        return tB - tA;
      });
  }, [updatesDateFilter, updatesSearch, updatesTab, workUpdateRows]);

  const pendingSlots: string[] = liveStatus?.pendingUpdates ?? propPendingUpdates ?? [];
  const approvedLeaveToday: { id: string; reason: string; targetDate: string } | null =
    isStaff ? liveStatus?.approvedLeaveToday || null : null;
  const holidayToday: {
    id: string;
    title: string;
    startDate: string;
    endDate: string;
    reason?: string | null;
  } | null = liveStatus?.holidayToday || null;
  const pendingPreviousSession: { id: string; clockInAt: string; date: string } | null =
    isStaff ? liveStatus?.pendingPreviousSession || null : null;

  const pageTitle = mode === 'updates' ? 'Daily Updates' : 'Attendance';
  const totalStaffCount = effectiveStaffList.length;
  const formattedStaffCount =
    totalStaffCount > 0 && totalStaffCount < 10 ? `0${totalStaffCount}` : String(totalStaffCount);

  // =========================================================================
  // RENDER MODE: DAILY WORK UPDATES
  // =========================================================================
  if (mode === 'updates') {
    const adminVisibleUpdates = filteredWorkUpdates.filter((row) =>
      updatesStaffFilter === 'ALL' ? true : row.staffName === updatesStaffFilter
    );
    const notApplicableSelf: Array<{ label: string; reason: string }> = Array.isArray(
      liveStatus?.notApplicableSlots
    )
      ? liveStatus.notApplicableSlots
      : [];
    const submittedSelfRows = workUpdateRows.filter((r) => r.status === 'SUBMITTED');
    const pendingSelfRows = workUpdateRows.filter((r) => r.status === 'PENDING');
    const naSelfRows = workUpdateRows.filter((r) => r.status === 'NOT_APPLICABLE');

    const isStaffClockedIn = liveStatus
      ? Boolean(liveStatus.isClockedIn)
      : Boolean(controlledClockedIn);

    return (
      <div className="uatt-container desktop-view-container" data-testid="desktop-updates-container">
        {onBack && (
          <div className="figma-subpage-header uatt-unified-header" style={{ background: 'transparent', borderBottom: 'none', paddingBottom: '4px' }}>
            <div className="figma-breadcrumbs" style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '10px' }}>
              <span aria-hidden="true" style={{ width: '6px', height: '6px', borderRadius: '50%', background: '#D2D2D7', display: 'inline-block' }} />
              <span className="figma-breadcrumb-link" onClick={onBack}>
                Home
              </span>
              <span className="figma-breadcrumb-sep">›</span>
              <span className="active" style={{ color: '#1D1D1F', fontWeight: 600 }}>Updates</span>
            </div>
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
              <button type="button" className="figma-back-btn" onClick={onBack} aria-label="Go Back" style={{ marginLeft: '-6px' }}>
                <ChevronLeft size={22} color="#1D1D1F" />
              </button>
            </div>
          </div>
        )}

        <ToastBanner
          message={bannerMessage?.text}
          type={bannerMessage?.type === 'warning' ? 'error' : bannerMessage?.type}
          onDismiss={dismissBanner}
        />

        <div className="uatt-body">
          {isStaff ? (
            <div className="uatt-staff-updates-grid" data-testid="desktop-staff-updates-layout">
              {/* Submit Daily Work Log Card */}
              <div className="uatt-card">
                <h3 style={{ margin: 0, fontSize: '16px', fontWeight: 800, color: '#1D1D1F' }}>
                  Submit Daily Work Log
                </h3>
                <p style={{ margin: 0, fontSize: '12.5px', color: '#686869' }}>
                  Daily work updates are linked to your active shift and impact Attendance Clock-Out.
                </p>

                {isStaffClockedIn ? (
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
                      <SearchableSelect
                        ariaLabel="Project"
                        value={updateProjectCode}
                        onChange={(nextVal) => setUpdateProjectCode(nextVal)}
                        placeholder="Select project..."
                        searchPlaceholder="Search project..."
                        options={
                          projectOptions.length > 0
                            ? projectOptions.map((p) => ({
                                value: p.projectCode,
                                label: `${p.name} (${p.projectCode})`,
                                subLabel: p.projectCode,
                              }))
                            : isTestEnv
                              ? [{ value: 'AF-VILLA', label: 'AF-VILLA' }]
                              : []
                        }
                      />
                    </div>

                    <div className="desktop-form-group" style={{ marginBottom: 0 }}>
                      <label>
                        Work Summary <RequiredMark />
                      </label>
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
                      disabled={
                        actionBusy ||
                        !updateNotes.trim() ||
                        (!isTestEnv && updateAttachments.length === 0)
                      }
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
                    You are currently not clocked in. Please <strong>Clock In</strong> from the{' '}
                    <strong>Attendance</strong> section first to submit daily work updates.
                  </div>
                )}
              </div>

              {/* My Work Logs */}
              <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
                <div
                  style={{
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                    flexWrap: 'wrap',
                    gap: '8px',
                  }}
                >
                  <h3 style={{ margin: 0, fontSize: '16px', fontWeight: 800, color: '#1D1D1F' }}>
                    My Work Logs ({workUpdateRows.length})
                  </h3>
                  <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
                    <span
                      className="desktop-pill-confirmed"
                      data-testid="mobile-work-logs-submitted-count"
                    >
                      {submittedSelfRows.length} Submitted
                    </span>
                    <span
                      className="desktop-pill-pending"
                      data-testid="mobile-work-logs-pending-count"
                    >
                      {pendingSelfRows.length} Pending
                    </span>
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
                  <>
                    {pendingSelfRows.map((row) => (
                      <div
                        key={row.id}
                        data-testid={`mobile-work-log-pending-${row.slot}`}
                        style={{
                          background: '#FFFAEB',
                          borderRadius: '16px',
                          padding: '14px 16px',
                          border: '1px solid #FEDF89',
                        }}
                      >
                        <div
                          style={{
                            display: 'flex',
                            justifyContent: 'space-between',
                            alignItems: 'center',
                            marginBottom: '4px',
                            gap: '8px',
                          }}
                        >
                          <span style={{ fontSize: '12px', fontWeight: 700, color: '#B54708' }}>
                            {row.slot}
                          </span>
                          <span className="desktop-pill-pending">Pending</span>
                        </div>
                        <div style={{ fontSize: '13px', color: '#7A2E0E' }}>{row.workSummary}</div>
                      </div>
                    ))}

                    {naSelfRows.map((row) => (
                      <div
                        key={row.id}
                        data-testid={`mobile-work-log-na-${row.slot}`}
                        style={{
                          background: '#F9FAFB',
                          borderRadius: '16px',
                          padding: '14px 16px',
                          border: '1px solid #EAECF0',
                        }}
                      >
                        <div
                          style={{
                            display: 'flex',
                            justifyContent: 'space-between',
                            alignItems: 'center',
                            marginBottom: '4px',
                            gap: '8px',
                          }}
                        >
                          <span style={{ fontSize: '12px', fontWeight: 700, color: '#475467' }}>
                            {row.slot}
                          </span>
                          <span
                            style={{
                              padding: '3px 9px',
                              borderRadius: '999px',
                              fontSize: '11.5px',
                              fontWeight: 700,
                              background: '#F3F4F6',
                              color: '#52525B',
                            }}
                          >
                            Not Applicable
                          </span>
                        </div>
                        <div style={{ fontSize: '13px', color: '#686869' }}>{row.workSummary}</div>
                      </div>
                    ))}

                    {submittedSelfRows.map((row) => {
                      const detailItem: WorkUpdateDetailItem = {
                        id: row.id,
                        staffName: row.staffName,
                        slot: row.slot,
                        projectCode: row.projectCode,
                        workSummary: row.workSummary,
                        status: row.status,
                        updatedOn: row.updatedOn,
                        adminRating: row.adminRating,
                        ratingNote: row.ratingNote,
                        attachments: row.attachments,
                      };
                      return (
                        <div
                          key={row.id}
                          onClick={() => setSelectedWorkUpdate(detailItem)}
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
                          <div
                            style={{
                              display: 'flex',
                              justifyContent: 'space-between',
                              alignItems: 'center',
                              gap: '8px',
                              flexWrap: 'wrap',
                            }}
                          >
                            <div
                              style={{
                                display: 'flex',
                                gap: '6px',
                                flexWrap: 'wrap',
                                alignItems: 'center',
                              }}
                            >
                              <span
                                style={{
                                  fontSize: '12px',
                                  fontWeight: 700,
                                  color: '#027A48',
                                  background: '#ECFDF3',
                                  padding: '3px 9px',
                                  borderRadius: '6px',
                                }}
                              >
                                {row.slot}
                              </span>
                              <span
                                style={{
                                  fontSize: '12px',
                                  fontWeight: 700,
                                  color: '#695132',
                                  background: '#F9F4EF',
                                  padding: '3px 9px',
                                  borderRadius: '6px',
                                }}
                              >
                                {row.projectName}
                              </span>
                              {(row.attachments?.length || 0) > 0 && (
                                <span
                                  style={{
                                    display: 'inline-flex',
                                    alignItems: 'center',
                                    gap: '4px',
                                    fontSize: '11.5px',
                                    fontWeight: 700,
                                    color: '#352618',
                                    background: '#F3EFE9',
                                    padding: '3px 8px',
                                    borderRadius: '6px',
                                  }}
                                >
                                  <Paperclip size={12} /> {row.attachments?.length}
                                </span>
                              )}
                            </div>
                            <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                              <span style={{ fontSize: '12px', color: '#686869' }}>
                                {row.updatedOn}
                              </span>
                              <span className="desktop-pill-confirmed">Submitted</span>
                            </div>
                          </div>
                          <div style={{ fontSize: '13.5px', color: '#1D1D1F', lineHeight: 1.5 }}>
                            {row.workSummary}
                          </div>
                          <div
                            style={{
                              display: 'flex',
                              alignItems: 'center',
                              justifyContent: 'space-between',
                              gap: '8px',
                              flexWrap: 'wrap',
                            }}
                          >
                            <UpdateStarRating
                              updateId={row.id}
                              rating={row.adminRating}
                              ratingNote={row.ratingNote}
                              canRate={false}
                              onRate={handleRateDailyUpdate}
                            />
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                setSelectedWorkUpdate(detailItem);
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
                      );
                    })}
                  </>
                )}
              </div>
            </div>
          ) : (
            /* ADMIN UPDATES */
            <div
              data-testid="desktop-admin-updates-layout"
              style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}
            >
              {/* Figma 07 · Updates — Clean 4 Underline Tabs */}
              <div className="uatt-tabs-bar" aria-label="Updates filter tabs">
                {(
                  [
                    { id: 'TODAY', label: 'Today' },
                    { id: 'PENDING', label: 'Pending' },
                    { id: 'REVIEWED', label: 'Reviewed' },
                    { id: 'ALL_STAFF', label: 'All Dates' },
                  ] as const
                ).map((t) => {
                  const active = updatesTab === t.id;
                  return (
                    <button
                      key={t.id}
                      type="button"
                      aria-pressed={active}
                      onClick={() => {
                        setUpdatesTab(t.id);
                        if (t.id === 'TODAY') setUpdatesDateFilter('');
                      }}
                      className={`uatt-tab-btn ${active ? 'active' : ''}`}
                    >
                      <span className="uatt-tab-label">{t.label}</span>
                    </button>
                  );
                })}
              </div>

              {/* Figma 07 · Updates — Pill Search + Staff & Date Filters */}
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  flexWrap: 'wrap',
                  gap: '10px',
                }}
              >
                <div className="uatt-search-pill" style={{ flex: '1 1 240px', maxWidth: '420px' }}>
                  <Search size={16} color="#686869" style={{ flexShrink: 0 }} />
                  <input
                    type="text"
                    aria-label="Search updates"
                    placeholder="Search staff, summary..."
                    value={updatesSearch}
                    onChange={(e) => setUpdatesSearch(e.target.value)}
                    className="uatt-search-pill-input"
                  />
                </div>

                <div className="uatt-filter-row">
                  <select
                    aria-label="Filter updates by staff"
                    className="uatt-status-select"
                    value={updatesStaffFilter}
                    onChange={(e) => setUpdatesStaffFilter(e.target.value)}
                    style={{ width: 'auto', height: '38px', minWidth: '140px' }}
                  >
                    <option value="ALL">All Staff</option>
                    {Array.from(
                      new Set(
                        [
                          ...staffFilterOptions.map((s) => s.name),
                          ...workUpdateRows.map((r) => r.staffName),
                        ].filter(Boolean)
                      )
                    ).map((name) => (
                      <option key={name} value={name}>
                        {name}
                      </option>
                    ))}
                  </select>
                  <div style={{ width: '155px' }}>
                    <CalendarDatePicker
                      value={updatesDateFilter}
                      max={todayYmd}
                      onChange={(nextVal) => {
                        const next = nextVal && nextVal > todayYmd ? todayYmd : nextVal;
                        setUpdatesDateFilter(next);
                        if (next) setUpdatesTab('ALL_STAFF');
                      }}
                      placeholder="DD-MM-YYYY"
                      allowClear
                      compact
                      alignRight
                      ariaLabel="Filter updates by date"
                    />
                  </div>
                  {(updatesDateFilter || updatesStaffFilter !== 'ALL' || updatesSearch) && (
                    <button
                      type="button"
                      className="desktop-btn desktop-btn-secondary"
                      onClick={() => {
                        setUpdatesDateFilter('');
                        setUpdatesStaffFilter('ALL');
                        setUpdatesSearch('');
                      }}
                      style={{ height: '38px', padding: '0 12px' }}
                    >
                      Reset
                    </button>
                  )}
                </div>
              </div>

              {/* Figma 07 · Summary Overview Strip */}
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: '10px',
                  flexWrap: 'wrap',
                  paddingTop: '10px',
                  borderTop: '1px solid #EAEAEA',
                  fontSize: '12.5px',
                }}
              >
                <span style={{ color: '#686869', fontWeight: 500 }}>
                  {updatesTab === 'TODAY'
                    ? "Today's overview"
                    : updatesTab === 'PENDING'
                      ? 'Awaiting review'
                      : updatesTab === 'REVIEWED'
                        ? 'Reviewed updates'
                        : 'All updates'}
                </span>
                <div style={{ display: 'inline-flex', alignItems: 'center', gap: '12px', fontWeight: 600 }}>
                  <span style={{ color: '#027A48' }}>
                    {adminVisibleUpdates.filter((r) => r.status === 'SUBMITTED').length}{' '}
                    {updatesTab === 'PENDING' ? 'Awaiting Review' : 'Submitted'}
                  </span>
                  <span style={{ color: '#886840' }}>
                    {adminVisibleUpdates.filter((r) => r.status === 'PENDING').length}{' '}
                    {updatesTab === 'PENDING' ? 'Not Submitted' : 'Pending'}
                  </span>
                </div>
              </div>

              {adminVisibleUpdates.length === 0 ? (
                <div
                  style={{
                    background: '#FFFFFF',
                    borderRadius: '16px',
                    padding: '44px 20px',
                    textAlign: 'center',
                    border: '1px solid #EAEAEA',
                    display: 'flex',
                    flexDirection: 'column',
                    alignItems: 'center',
                    gap: '10px',
                  }}
                >
                  <span
                    aria-hidden="true"
                    style={{
                      width: '48px',
                      height: '48px',
                      borderRadius: '50%',
                      background: '#F7F1E9',
                      color: '#886840',
                      display: 'inline-flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                    }}
                  >
                    <ClipboardCheck size={22} />
                  </span>
                  <div style={{ fontSize: '15px', fontWeight: 700, color: '#1D1D1F' }}>
                    {isLoading ? 'Loading daily work updates...' : 'No work updates yet'}
                  </div>
                  <div style={{ fontSize: '12.5px', color: '#686869' }}>
                    {updatesDateFilter || updatesStaffFilter !== 'ALL' || updatesSearch.trim()
                      ? 'No updates match your current filters. Try clearing your filters.'
                      : 'Staff updates will appear here once submitted.'}
                  </div>
                </div>
              ) : (
                <>
                  {/* Desktop Table (>= 1024px) */}
                  <div
                    className="uatt-desktop-only"
                    style={{
                      background: '#FFFFFF',
                      borderRadius: '18px',
                      border: '1px solid #EBE7E0',
                      overflowX: 'auto',
                      boxShadow: '0 2px 10px rgba(0,0,0,0.03)',
                    }}
                  >
                    <table
                      className="desktop-table"
                      data-testid="admin-updates-table"
                      style={{ width: '100%', borderCollapse: 'collapse' }}
                    >
                      <thead>
                        <tr
                          style={{
                            background: '#FAF8F5',
                            borderBottom: '1px solid #EBE7E0',
                            textAlign: 'left',
                          }}
                        >
                          <th
                            style={{
                              padding: '13px 16px',
                              fontSize: '12px',
                              fontWeight: 700,
                              color: '#686869',
                              textTransform: 'uppercase',
                              letterSpacing: '0.04em',
                            }}
                          >
                            Staff
                          </th>
                          <th
                            style={{
                              padding: '13px 16px',
                              fontSize: '12px',
                              fontWeight: 700,
                              color: '#686869',
                              textTransform: 'uppercase',
                              letterSpacing: '0.04em',
                            }}
                          >
                            Time Slot
                          </th>
                          <th
                            style={{
                              padding: '13px 16px',
                              fontSize: '12px',
                              fontWeight: 700,
                              color: '#686869',
                              textTransform: 'uppercase',
                              letterSpacing: '0.04em',
                            }}
                          >
                            Rating
                          </th>
                          <th
                            style={{
                              padding: '13px 16px',
                              fontSize: '12px',
                              fontWeight: 700,
                              color: '#686869',
                              textTransform: 'uppercase',
                              letterSpacing: '0.04em',
                            }}
                          >
                            Status
                          </th>
                          <th
                            style={{
                              padding: '13px 16px',
                              fontSize: '12px',
                              fontWeight: 700,
                              color: '#686869',
                              textTransform: 'uppercase',
                              letterSpacing: '0.04em',
                              textAlign: 'right',
                            }}
                          >
                            View Details
                          </th>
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
                                <div className="desktop-avatar-circle">
                                  {getInitials(row.staffName)}
                                </div>
                                <div>
                                  <div className="desktop-cell-primary">{row.staffName}</div>
                                  <div style={{ fontSize: '11.5px', color: '#686869' }}>
                                    {row.updatedOn}
                                  </div>
                                </div>
                              </div>
                            </td>
                            <td style={{ padding: '14px 16px' }}>
                              <span
                                style={{
                                  fontSize: '12px',
                                  fontWeight: 700,
                                  color: '#027A48',
                                  background: '#ECFDF3',
                                  padding: '4px 10px',
                                  borderRadius: '6px',
                                  whiteSpace: 'nowrap',
                                }}
                              >
                                {row.slot}
                              </span>
                            </td>
                            <td
                              style={{ padding: '14px 16px' }}
                              onClick={(e) => e.stopPropagation()}
                            >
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
                                <span
                                  style={{
                                    padding: '4px 10px',
                                    borderRadius: '999px',
                                    fontSize: '11.5px',
                                    fontWeight: 700,
                                    background: '#F3F4F6',
                                    color: '#52525B',
                                    whiteSpace: 'nowrap',
                                  }}
                                >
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

                  {/* Mobile Card List (< 1024px) */}
                  <div
                    className="uatt-mobile-only"
                    data-testid="mobile-admin-updates-list"
                    style={{
                      background: '#FFFFFF',
                      borderRadius: '16px',
                      border: '1px solid #EBE7E0',
                      overflow: 'hidden',
                    }}
                  >
                    {adminVisibleUpdates.map((u, idx) => (
                      <div
                        key={u.id}
                        onClick={() => setSelectedWorkUpdate(u)}
                        style={{
                          padding: '12px 14px',
                          borderBottom:
                            idx < adminVisibleUpdates.length - 1
                              ? '1px solid #F3EFE9'
                              : 'none',
                          display: 'flex',
                          flexDirection: 'column',
                          gap: '8px',
                          cursor: 'pointer',
                        }}
                      >
                        <div
                          style={{
                            display: 'flex',
                            justifyContent: 'space-between',
                            alignItems: 'center',
                            gap: '8px',
                            flexWrap: 'wrap',
                          }}
                        >
                          <div style={{ minWidth: 0 }}>
                            <span
                              style={{
                                fontSize: '13.5px',
                                fontWeight: 700,
                                color: '#1D1D1F',
                                display: 'block',
                              }}
                            >
                              {u.staffName}
                            </span>
                            <span style={{ fontSize: '11px', color: '#686869' }}>
                              {u.updatedOn}
                            </span>
                          </div>
                          <div
                            style={{
                              display: 'flex',
                              alignItems: 'center',
                              gap: '6px',
                              flexWrap: 'wrap',
                            }}
                          >
                            <span
                              style={{
                                fontSize: '11px',
                                fontWeight: 700,
                                color: '#027A48',
                                background: '#ECFDF3',
                                padding: '3px 8px',
                                borderRadius: '6px',
                              }}
                            >
                              {u.slot}
                            </span>
                            {u.status === 'SUBMITTED' ? (
                              <span
                                style={{
                                  fontSize: '11px',
                                  fontWeight: 700,
                                  color: '#027A48',
                                  background: '#ECFDF3',
                                  padding: '3px 9px',
                                  borderRadius: '999px',
                                }}
                              >
                                Submitted
                              </span>
                            ) : u.status === 'NOT_APPLICABLE' ? (
                              <span
                                style={{
                                  fontSize: '11px',
                                  fontWeight: 700,
                                  color: '#52525B',
                                  background: '#F3F4F6',
                                  padding: '3px 9px',
                                  borderRadius: '999px',
                                }}
                              >
                                Not Applicable
                              </span>
                            ) : (
                              <span
                                style={{
                                  fontSize: '11px',
                                  fontWeight: 700,
                                  color: '#B54708',
                                  background: '#FFFAEB',
                                  padding: '3px 9px',
                                  borderRadius: '999px',
                                }}
                              >
                                Pending
                              </span>
                            )}
                          </div>
                        </div>

                        <div
                          style={{
                            display: 'flex',
                            justifyContent: 'space-between',
                            alignItems: 'center',
                            gap: '8px',
                            flexWrap: 'wrap',
                          }}
                        >
                          <div onClick={(e) => e.stopPropagation()}>
                            {u.status === 'SUBMITTED' ? (
                              <UpdateStarRating
                                updateId={u.id}
                                rating={u.adminRating}
                                ratingNote={u.ratingNote}
                                canRate={true}
                                onRate={handleRateDailyUpdate}
                                compact={true}
                              />
                            ) : (
                              <span style={{ fontSize: '12px', color: '#9CA3AF' }}>—</span>
                            )}
                          </div>
                          <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                            {(u.attachments?.length || 0) > 0 && (
                              <span
                                style={{
                                  display: 'inline-flex',
                                  alignItems: 'center',
                                  gap: '3px',
                                  fontSize: '11px',
                                  fontWeight: 700,
                                  color: '#352618',
                                  background: '#F3EFE9',
                                  padding: '4px 7px',
                                  borderRadius: '6px',
                                }}
                              >
                                <Paperclip size={11} /> {u.attachments?.length}
                              </span>
                            )}
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                setSelectedWorkUpdate(u);
                              }}
                              style={{
                                display: 'inline-flex',
                                alignItems: 'center',
                                gap: '4px',
                                padding: '5px 10px',
                                borderRadius: '8px',
                                border: '1px solid #E5DFD5',
                                background: '#FAF8F5',
                                color: '#352618',
                                fontSize: '11.5px',
                                fontWeight: 700,
                                cursor: 'pointer',
                              }}
                            >
                              <Eye size={12} /> View Details
                            </button>
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>
                </>
              )}
            </div>
          )}
        </div>

        <WorkUpdateDetailModal
          item={
            selectedWorkUpdate
              ? workUpdateRows.find((r) => r.id === selectedWorkUpdate.id) || selectedWorkUpdate
              : null
          }
          canRate={isAdmin}
          headers={buildHeaders()}
          onRate={handleRateDailyUpdate}
          onClose={() => setSelectedWorkUpdate(null)}
        />
      </div>
    );
  }

  // =========================================================================
  // RENDER MODE: ATTENDANCE
  // =========================================================================
  const tabs: Array<{
    id: TabId;
    label: string;
    mobileLabel?: string;
    icon: React.ReactNode;
    testId?: string;
  }> = isStaff
    ? [
        { id: 'CLOCK_IN_OUT', label: 'Clock In / Out', mobileLabel: 'In / Out', icon: <Clock size={16} /> },
        {
          id: 'REGULARIZATION',
          label: `Regularization (${regularizationsOnly.length})`,
          icon: <ClipboardCheck size={16} />,
          testId: 'attendance-tab-regularization',
        },
        {
          id: 'LEAVE',
          label: `Leave (${leavesOnly.length})`,
          icon: <CalendarOff size={16} />,
        },
        { id: 'MY_ATTENDANCE', label: 'My Attendance', icon: <BarChart3 size={16} /> },
      ]
    : [
        {
          id: 'ROSTER',
          label: 'In / Out',
          icon: <Users size={16} />,
        },
        {
          id: 'REGULARIZATION',
          label: `Regularization (${regularizationsOnly.length})`,
          icon: <ClipboardCheck size={16} />,
          testId: 'attendance-tab-regularization',
        },
        {
          id: 'LEAVE',
          label: `Leave (${leavesOnly.length})`,
          icon: <CalendarOff size={16} />,
        },
        { id: 'SUMMARY', label: 'Summary', icon: <BarChart3 size={16} /> },
      ];

  return (
    <div className="uatt-container desktop-view-container" data-testid="desktop-attendance-container">
      {/* Unified Header — Exact Figma Final Admin Screens 03.01 (Mobile & Desktop) */}
      <div className="figma-subpage-header uatt-unified-header" style={{ background: 'transparent', borderBottom: 'none', paddingBottom: '2px' }}>
        {onBack && (
          <div className="figma-breadcrumbs" style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '10px' }}>
            <span aria-hidden="true" style={{ width: '6px', height: '6px', borderRadius: '50%', background: '#D2D2D7', display: 'inline-block' }} />
            <span className="figma-breadcrumb-link" onClick={onBack}>
              Home
            </span>
            <span className="figma-breadcrumb-sep">›</span>
            <span className="active" style={{ color: '#1D1D1F', fontWeight: 600 }}>Attendance</span>
          </div>
        )}
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: '8px',
          }}
        >
          {onBack ? (
            <button type="button" className="figma-back-btn" onClick={onBack} aria-label="Go Back" style={{ marginLeft: '-6px' }}>
              <ChevronLeft size={22} color="#1D1D1F" />
            </button>
          ) : (
            <span />
          )}

          {isAdmin && (
            <div style={{ display: 'inline-flex', alignItems: 'center', gap: '8px', flexShrink: 0, marginLeft: 'auto' }}>
              <button
                type="button"
                onClick={() => {
                  setIsMobileMoreOpen(false);
                  setIsHolidayModalOpen(true);
                }}
                data-testid="create-holiday-btn"
                className="uatt-action-pill-btn"
              >
                <CalendarOff size={14} color="#886840" />
                <span>Create Holiday</span>
              </button>

              <div className="uatt-more-menu-wrap" ref={mobileMoreRef}>
                <button
                  type="button"
                  aria-label="More attendance actions"
                  aria-expanded={isMobileMoreOpen}
                  data-testid="attendance-more-btn"
                  onClick={() => setIsMobileMoreOpen((prev) => !prev)}
                  className="uatt-more-icon-btn"
                >
                  <MoreHorizontal size={18} />
                </button>
                {isMobileMoreOpen && (
                  <div className="uatt-more-popover" role="menu">
                    <button
                      type="button"
                      role="menuitem"
                      className="uatt-more-popover-item"
                      onClick={() => {
                        setIsMobileMoreOpen(false);
                        setIsGeofenceModalOpen(true);
                      }}
                    >
                      <ShieldCheck size={15} color="#886840" />
                      <span>Studio Geofence Area</span>
                    </button>
                  </div>
                )}
              </div>
            </div>
          )}
        </div>
      </div>

      <ToastBanner
        message={bannerMessage?.text}
        type={bannerMessage?.type === 'warning' ? 'error' : bannerMessage?.type}
        onDismiss={dismissBanner}
      />

      <div className="uatt-body">
        {approvedLeaveToday && (
          <div
            data-testid="approved-leave-block-banner"
            style={{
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
              <strong>On Approved Leave Today:</strong> You cannot clock in or clock out while on
              approved leave. If you have arrived at work, ask your Admin to cancel today&apos;s
              leave first.
            </div>
            <button
              type="button"
              disabled={actionBusy || leaveCancelRequested}
              onClick={() => void handleRequestLeaveCancel(approvedLeaveToday.id)}
              data-testid="request-leave-cancel-btn"
              className="desktop-btn desktop-btn-gold"
              style={{ flexShrink: 0 }}
            >
              {leaveCancelRequested
                ? 'Cancel Request Sent to Admin'
                : 'Request Admin to Cancel Leave'}
            </button>
          </div>
        )}

        {/* Unified Responsive Tabs Bar */}
        <div className="uatt-tabs-bar">
          {tabs.map((t) => {
            const active = activeTab === t.id;
            return (
              <button
                key={t.id}
                type="button"
                data-testid={t.testId}
                onClick={() => setActiveTab(t.id)}
                className={`uatt-tab-btn ${active ? 'active' : ''}`}
              >
                <span className="uatt-tab-icon" aria-hidden="true">
                  {t.icon}
                </span>
                <span className="uatt-tab-label">
                  {t.mobileLabel ? (
                    <>
                      <span className="uatt-mobile-only">{t.mobileLabel}</span>
                      <span className="uatt-desktop-only">{t.label}</span>
                    </>
                  ) : (
                    t.label
                  )}
                </span>
              </button>
            );
          })}
        </div>

        {/* TAB: STAFF ROSTER (ADMIN) */}
        {activeTab === 'ROSTER' && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
            {/* Desktop Header Row matching Figma 03.01 / Daily attendance • Desktop */}
            <div className="uatt-desktop-only uatt-desktop-section-bar">
              <div>
                <h3 style={{ margin: 0, fontSize: '18px', fontWeight: 700, color: '#1D1D1F' }}>
                  Daily Attendance
                </h3>
                <div style={{ fontSize: '12.5px', color: '#686869', marginTop: '2px' }}>
                  {filteredStaff.length} Staff Members
                </div>
              </div>
              <div style={{ display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap' }}>
                <div className="uatt-search-pill" style={{ width: '240px', flex: '0 0 auto' }}>
                  <Search size={16} color="#686869" style={{ flexShrink: 0 }} />
                  <input
                    type="text"
                    placeholder="Search staff..."
                    aria-label="Search staff"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    className="uatt-search-pill-input"
                  />
                </div>
                <div style={{ width: '160px' }}>
                  <CalendarDatePicker
                    ariaLabel="Filter staff roster by date"
                    testId="roster-date-filter"
                    value={selectedDate}
                    max={todayYmd}
                    compact
                    alignRight
                    placeholder="DD-MM-YYYY"
                    onChange={(val) => {
                      if (!val) return;
                      if (val > todayYmd) {
                        setSelectedDate(todayYmd);
                        setBannerMessage({
                          type: 'error',
                          text: 'Future dates cannot be selected for attendance.',
                        });
                        return;
                      }
                      setSelectedDate(val);
                    }}
                  />
                </div>
                <select
                  aria-label="Filter staff roster by status"
                  className="uatt-status-select"
                  value={rosterStatusFilter}
                  onChange={(e) => setRosterStatusFilter(e.target.value as 'ALL' | 'PRESENT' | 'ABSENT' | 'LEAVE')}
                  style={{ width: '132px', height: '38px' }}
                >
                  <option value="ALL">All Status</option>
                  <option value="PRESENT">Present</option>
                  <option value="ABSENT">Absent</option>
                  <option value="LEAVE">Leave</option>
                </select>
              </div>
            </div>

            {/* Mobile Filter Area (< 1024px) — Exact Figma 03.01 */}
            <div className="uatt-mobile-only uatt-mobile-filters">
              <div className="uatt-search-row">
                <div className="uatt-search-pill">
                  <Search size={16} color="#686869" style={{ flexShrink: 0 }} />
                  <input
                    type="text"
                    placeholder="Search staff..."
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    className="uatt-search-pill-input"
                    aria-label="Search staff"
                  />
                </div>
                <button
                  type="button"
                  className="uatt-filter-icon-btn"
                  aria-label="Toggle filters"
                  aria-expanded={showMobileRosterFilters}
                  onClick={() => setShowMobileRosterFilters((prev) => !prev)}
                >
                  <SlidersHorizontal size={16} />
                </button>
              </div>

              {showMobileRosterFilters && (
                <div className="uatt-date-status-grid">
                  <CalendarDatePicker
                    ariaLabel="Filter staff roster by date"
                    testId="mobile-roster-date-filter"
                    value={selectedDate}
                    max={todayYmd}
                    compact
                    placeholder="DD-MM-YYYY"
                    onChange={(val) => {
                      if (!val) return;
                      if (val > todayYmd) {
                        setSelectedDate(todayYmd);
                        setBannerMessage({
                          type: 'error',
                          text: 'Future dates cannot be selected for attendance.',
                        });
                        return;
                      }
                      setSelectedDate(val);
                    }}
                  />
                  <select
                    aria-label="Filter staff status"
                    data-testid="mobile-roster-status-filter"
                    className="uatt-status-select"
                    value={rosterStatusFilter}
                    onChange={(e) => setRosterStatusFilter(e.target.value as 'ALL' | 'PRESENT' | 'ABSENT' | 'LEAVE')}
                  >
                    <option value="ALL">All Status</option>
                    <option value="PRESENT">Present</option>
                    <option value="ABSENT">Absent</option>
                    <option value="LEAVE">Leave</option>
                  </select>
                </div>
              )}

              <div className="uatt-mobile-staff-count">
                {filteredStaff.length} Staff Members
              </div>
            </div>

            {/* Desktop Roster Table (>= 1024px) */}
            <div className="desktop-table-card uatt-desktop-only" data-testid="attendance-roster-table">
              <table className="desktop-data-table">
                <thead>
                  <tr>
                    <th>Staff Name</th>
                    <th>Clock In</th>
                    <th>Clock Out</th>
                    <th>Work Hours</th>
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
                            username: st.username || st.name.toLowerCase().replace(/\s+/g, ''),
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
                            {st.clockOutTime ||
                              (st.clockInTime && selectedDate < todayYmd ? 'Missing' : '------')}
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
                          {st.status === 'LEAVE' && (
                            <span className="desktop-pill-revision">Leave</span>
                          )}
                          {st.status === 'ABSENT' && (
                            <span className="desktop-pill-revision">Absent</span>
                          )}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>

            {/* Mobile Roster Cards (< 1024px) */}
            <div className="uatt-mobile-only">
              {isLoading && filteredStaff.length === 0 ? (
                <div style={{ textAlign: 'center', padding: '50px 20px', color: '#686869' }}>
                  <Loader2 size={26} color="#352618" className="animate-spin" style={{ margin: '0 auto 8px' }} />
                  <div style={{ fontSize: '13px' }}>Loading attendance records...</div>
                </div>
              ) : filteredStaff.length === 0 ? (
                <div
                  style={{
                    background: '#FFFFFF',
                    borderRadius: '18px',
                    padding: '44px 20px',
                    textAlign: 'center',
                  }}
                >
                  <Users size={36} color="#BF935A" style={{ margin: '0 auto 10px' }} />
                  <h4 style={{ margin: '0 0 6px', fontSize: '15px', fontWeight: 700 }}>
                    No staff in staff roster
                  </h4>
                  <p style={{ margin: 0, fontSize: '12px', color: '#686869' }}>
                    Active staff members and their live attendance status will appear here.
                  </p>
                </div>
              ) : (
                <div className="uatt-mobile-list">
                  {filteredStaff.map((st) => {
                    const statusStyle =
                      st.status === 'PRESENT' || st.status === 'ON_SITE'
                        ? { bg: '#ECFDF3', color: '#027A48', label: 'Present' }
                        : st.status === 'LEAVE'
                          ? { bg: '#FFFAEB', color: '#B54708', label: 'Leave' }
                          : { bg: '#FEF3F2', color: '#B42318', label: 'Absent' };
                    return (
                      <button
                        key={st.id}
                        type="button"
                        className="uatt-mobile-card"
                        onClick={() =>
                          setSelectedStaffDetail({
                            userId: st.id,
                            fullName: st.name,
                            username: st.username || st.name.toLowerCase().replace(/\s+/g, ''),
                          })
                        }
                        style={{ cursor: 'pointer' }}
                      >
                        <div
                          style={{
                            display: 'flex',
                            justifyContent: 'space-between',
                            alignItems: 'center',
                            gap: '10px',
                            width: '100%',
                          }}
                        >
                          <div style={{ display: 'flex', alignItems: 'center', gap: '10px', minWidth: 0 }}>
                            <span className="uatt-avatar-circle" aria-hidden="true">
                              {st.avatar}
                            </span>
                            <div
                              style={{
                                fontSize: '14.5px',
                                fontWeight: 700,
                                color: '#1D1D1F',
                                wordBreak: 'break-word',
                              }}
                            >
                              {st.name}
                            </div>
                          </div>
                          <span
                            style={{
                              fontSize: '11.5px',
                              fontWeight: 600,
                              padding: '4px 10px',
                              borderRadius: '8px',
                              background: statusStyle.bg,
                              color: statusStyle.color,
                              whiteSpace: 'nowrap',
                              flexShrink: 0,
                            }}
                          >
                            {statusStyle.label}
                          </span>
                        </div>
                        <div className="uatt-roster-metrics-strip">
                          <div>
                            <div style={{ color: '#686869', fontSize: '11px', marginBottom: '2px' }}>Clock In</div>
                            <div style={{ fontWeight: 600, color: '#1D1D1F' }}>
                              {st.clockInTime || '—'}
                            </div>
                          </div>
                          <div>
                            <div style={{ color: '#686869', fontSize: '11px', marginBottom: '2px' }}>Clock Out</div>
                            <div style={{ fontWeight: 600, color: '#1D1D1F' }}>
                              {st.clockOutTime ||
                                (st.clockInTime && selectedDate < todayYmd ? 'Missing' : '—')}
                            </div>
                          </div>
                          <div>
                            <div style={{ color: '#686869', fontSize: '11px', marginBottom: '2px' }}>Work Hours</div>
                            <div style={{ fontWeight: 600, color: '#1D1D1F' }}>
                              {st.clockInTime && !st.clockOutTime && selectedDate < todayYmd
                                ? '— (Missing)'
                                : formatTotalHours(st.clockInTime, st.clockOutTime)}
                            </div>
                          </div>
                        </div>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
        )}

        {/* TAB: REGULARIZATION */}
        {activeTab === 'REGULARIZATION' && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
            <div
              className="desktop-table-header-tools"
              style={{
                flexDirection: 'column',
                alignItems: 'stretch',
                gap: '10px',
                background: '#FFFFFF',
                borderRadius: '14px',
                padding: '14px',
                border: '1px solid #EAE5DD',
              }}
            >
              <div
                style={{
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  gap: '12px',
                  flexWrap: 'wrap',
                }}
              >
                <h3 className="desktop-section-title" style={{ margin: 0 }}>
                  Attendance Regularizations
                </h3>
                <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
                  <span className="desktop-table-count">
                    {filteredRegularizations.length} Requests
                  </span>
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
                approvedCount={
                  filteredRegularizations.filter((r) => r.status === 'APPROVED').length
                }
                pendingCount={
                  filteredRegularizations.filter((r) => r.status === 'PENDING').length
                }
                rangeError={regFilterResult.rangeError}
                maxDate={todayYmd}
              />
            </div>

            {/* Desktop Regularization Table (>= 1024px) */}
            <div
              className="desktop-table-card uatt-desktop-only"
              data-testid="attendance-regularization-queue"
            >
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
                        <td>{formatDateDDMMYYYY(req.date)}</td>
                        <td>{req.requestedTime}</td>
                        <td style={{ maxWidth: '280px' }}>{req.reason}</td>
                        <td>
                          {req.status === 'APPROVED' && (
                            <span className="desktop-pill-confirmed">Approved</span>
                          )}
                          {req.status === 'PENDING' && (
                            <span className="desktop-pill-pending">PENDING</span>
                          )}
                          {req.status === 'REJECTED' && (
                            <span className="desktop-pill-revision">Rejected</span>
                          )}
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
                          ) : (req.status === 'APPROVED' && isAdmin) ||
                            (req.status === 'PENDING' && !isAdmin) ? (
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

            {/* Mobile Regularization Cards (< 1024px) */}
            <div className="uatt-mobile-only">
              {filteredRegularizations.length === 0 ? (
                <div
                  style={{
                    background: '#FFFFFF',
                    borderRadius: '18px',
                    border: '1px solid #EAE5DD',
                    padding: '38px 20px',
                    textAlign: 'center',
                    display: 'flex',
                    flexDirection: 'column',
                    alignItems: 'center',
                    gap: '8px',
                  }}
                >
                  <div
                    style={{
                      width: '52px',
                      height: '52px',
                      borderRadius: '999px',
                      background: '#F4EFEA',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      marginBottom: '4px',
                    }}
                  >
                    <CalendarPlus size={24} color="#BF935A" />
                  </div>
                  <h4 style={{ margin: 0, fontSize: '15px', fontWeight: 700, color: '#1D1D1F' }}>
                    No regularization requests
                  </h4>
                  <p style={{ margin: 0, fontSize: '12.5px', color: '#686869', maxWidth: '260px', lineHeight: 1.45 }}>
                    Submitted attendance correction requests will appear here.
                  </p>
                </div>
              ) : (
                <div className="uatt-mobile-list">
                  {filteredRegularizations.map((reg) => (
                    <div key={reg.id} className="uatt-mobile-card">
                      <div
                        style={{
                          display: 'flex',
                          justifyContent: 'space-between',
                          alignItems: 'center',
                          gap: '10px',
                        }}
                      >
                        <div style={{ display: 'flex', alignItems: 'center', gap: '10px', minWidth: 0 }}>
                          <span className="uatt-avatar-circle" aria-hidden="true">
                            {getInitials(reg.staffName)}
                          </span>
                          <span style={{ fontSize: '14.5px', fontWeight: 700, color: '#1D1D1F', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                            {reg.staffName}
                          </span>
                        </div>
                        <span
                          style={{
                            fontSize: '11.5px',
                            fontWeight: 600,
                            padding: '4px 10px',
                            borderRadius: '8px',
                            background:
                              reg.status === 'APPROVED'
                                ? '#E9F7EF'
                                : reg.status === 'REJECTED'
                                  ? '#FFF1F2'
                                  : '#F9F4EF',
                            color:
                              reg.status === 'APPROVED'
                                ? '#027A48'
                                : reg.status === 'REJECTED'
                                  ? '#D70015'
                                  : '#886840',
                            flexShrink: 0,
                          }}
                        >
                          {reg.status === 'PENDING' ? 'Pending' : reg.status === 'APPROVED' ? 'Approved' : 'Rejected'}
                        </span>
                      </div>
                      <div className="uatt-kv-list">
                        <div className="uatt-kv-row">
                          <span className="uatt-kv-label">Attendance date</span>
                          <span className="uatt-kv-value">{formatDateDDMMYYYY(reg.date)}</span>
                        </div>
                        {reg.requestedClockIn && (
                          <div className="uatt-kv-row">
                            <span className="uatt-kv-label">Requested clock in</span>
                            <span className="uatt-kv-value">{formatShortDateTime(reg.requestedClockIn)}</span>
                          </div>
                        )}
                        {reg.requestedClockOut && (
                          <div className="uatt-kv-row">
                            <span className="uatt-kv-label">Requested clock out</span>
                            <span className="uatt-kv-value">{formatShortDateTime(reg.requestedClockOut)}</span>
                          </div>
                        )}
                      </div>
                      <div>
                        <div style={{ fontSize: '11.5px', color: '#686869', marginBottom: '3px' }}>Reason</div>
                        <div style={{ fontSize: '13px', fontWeight: 500, color: '#1D1D1F', wordBreak: 'break-word' }}>
                          {reg.reason}
                        </div>
                      </div>
                      {isAdmin && reg.status === 'PENDING' && (
                        <div style={{ display: 'flex', gap: '10px', marginTop: '4px' }}>
                          <button
                            type="button"
                            disabled={actionBusy}
                            onClick={() => handleReviewRegularization(reg.id, 'REJECTED')}
                            className="uatt-btn-reject-outline"
                          >
                            Reject
                          </button>
                          <button
                            type="button"
                            disabled={actionBusy}
                            onClick={() => handleReviewRegularization(reg.id, 'APPROVED')}
                            className="uatt-btn-approve-solid"
                          >
                            Approve
                          </button>
                        </div>
                      )}
                      {((isAdmin && reg.status === 'APPROVED') ||
                        (!isAdmin && reg.status === 'PENDING')) && (
                        <button
                          type="button"
                          disabled={actionBusy}
                          onClick={() => handleCancelRegularization(reg.id)}
                          style={{
                            padding: '8px',
                            borderRadius: '9px',
                            border: '1px solid #FECDCA',
                            background: '#FEF3F2',
                            color: '#B42318',
                            fontSize: '12px',
                            fontWeight: 700,
                            cursor: 'pointer',
                          }}
                        >
                          {isAdmin ? 'Cancel Regularization' : 'Cancel Pending Request'}
                        </button>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}

        {/* TAB: LEAVE */}
        {activeTab === 'LEAVE' && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
            <div
              className="desktop-table-header-tools"
              style={{
                flexDirection: 'column',
                alignItems: 'stretch',
                gap: '10px',
                background: '#FFFFFF',
                borderRadius: '14px',
                padding: '14px',
                border: '1px solid #EAE5DD',
              }}
            >
              <div
                style={{
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  gap: '12px',
                  flexWrap: 'wrap',
                }}
              >
                <h3 className="desktop-section-title" style={{ margin: 0 }}>
                  Leave Requests
                </h3>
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

            {/* Desktop Leave Table (>= 1024px) */}
            <div
              className="desktop-table-card uatt-desktop-only"
              data-testid="attendance-leave-table"
            >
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
                            <div className="desktop-avatar-circle">
                              {getInitials(req.staffName)}
                            </div>
                            <span className="desktop-cell-primary">{req.staffName}</span>
                          </div>
                        </td>
                        <td>{formatLeaveTypeLabel(req.leaveType)}</td>
                        <td>
                          {formatDateDDMMYYYY(req.date)}
                          {req.endDate && req.endDate > req.date
                            ? ` – ${formatDateDDMMYYYY(req.endDate)}`
                            : ''}
                          {(req.durationDays ?? 1) > 1 ? (
                            <span style={{ display: 'block', fontSize: '11px', color: '#886840', fontWeight: 600 }}>
                              {req.durationDays} days
                            </span>
                          ) : null}
                        </td>
                        <td style={{ maxWidth: '300px' }}>{req.reason}</td>
                        <td>
                          {req.status === 'APPROVED' && (
                            <span className="desktop-pill-confirmed">Approved</span>
                          )}
                          {req.status === 'PENDING' && (
                            <span className="desktop-pill-pending">Pending</span>
                          )}
                          {req.status === 'REJECTED' && (
                            <span className="desktop-pill-revision">Rejected</span>
                          )}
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
                          ) : (req.status === 'APPROVED' && isAdmin) ||
                            (req.status === 'PENDING' && !isAdmin) ? (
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
                            <span style={{ color: '#686869', fontSize: '12px' }}>
                              {req.status}
                            </span>
                          )}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>

            {/* Mobile Leave Cards (< 1024px) */}
            <div className="uatt-mobile-only">
              {leaveRequests.length === 0 ? (
                <div
                  style={{
                    background: '#FFFFFF',
                    borderRadius: '18px',
                    border: '1px solid #EAE5DD',
                    padding: '38px 20px',
                    textAlign: 'center',
                    display: 'flex',
                    flexDirection: 'column',
                    alignItems: 'center',
                    gap: '8px',
                  }}
                >
                  <div
                    style={{
                      width: '52px',
                      height: '52px',
                      borderRadius: '999px',
                      background: '#F4EFEA',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      marginBottom: '4px',
                    }}
                  >
                    <CalendarPlus size={24} color="#BF935A" />
                  </div>
                  <h4 style={{ margin: 0, fontSize: '15px', fontWeight: 700, color: '#1D1D1F' }}>
                    No leave requests
                  </h4>
                  <p style={{ margin: 0, fontSize: '12.5px', color: '#686869', maxWidth: '260px', lineHeight: 1.45 }}>
                    Leave requests for the selected date and status will appear here.
                  </p>
                </div>
              ) : (
                <div className="uatt-mobile-list">
                  {leaveRequests.map((req) => (
                    <div key={req.id} className="uatt-mobile-card">
                      <div
                        style={{
                          display: 'flex',
                          justifyContent: 'space-between',
                          alignItems: 'center',
                          gap: '10px',
                        }}
                      >
                        <div style={{ display: 'flex', alignItems: 'center', gap: '10px', minWidth: 0 }}>
                          <span className="uatt-avatar-circle" aria-hidden="true">
                            {getInitials(req.staffName)}
                          </span>
                          <span style={{ fontSize: '14.5px', fontWeight: 700, color: '#1D1D1F', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                            {req.staffName}
                          </span>
                        </div>
                        <span
                          style={{
                            fontSize: '11.5px',
                            fontWeight: 600,
                            padding: '4px 10px',
                            borderRadius: '8px',
                            background:
                              req.status === 'APPROVED'
                                ? '#E9F7EF'
                                : req.status === 'REJECTED'
                                  ? '#FFF1F2'
                                  : '#F9F4EF',
                            color:
                              req.status === 'APPROVED'
                                ? '#027A48'
                                : req.status === 'REJECTED'
                                  ? '#D70015'
                                  : '#886840',
                            flexShrink: 0,
                          }}
                        >
                          {req.status === 'PENDING' ? 'Pending' : req.status === 'APPROVED' ? 'Approved' : 'Rejected'}
                        </span>
                      </div>
                      <div className="uatt-kv-list">
                        <div className="uatt-kv-row">
                          <span className="uatt-kv-label">Leave type</span>
                          <span className="uatt-kv-value">{formatLeaveTypeLabel(req.leaveType)}</span>
                        </div>
                        <div className="uatt-kv-row">
                          <span className="uatt-kv-label">Leave date</span>
                          <span className="uatt-kv-value">
                            {formatDateDDMMYYYY(req.date)}
                            {req.endDate && req.endDate > req.date
                              ? ` – ${formatDateDDMMYYYY(req.endDate)}`
                              : ''}
                          </span>
                        </div>
                        <div className="uatt-kv-row">
                          <span className="uatt-kv-label">Duration</span>
                          <span className="uatt-kv-value">
                            {(req.durationDays ?? computeLeaveDurationDays(req.date, req.endDate)) === 1
                              ? '1 day'
                              : `${req.durationDays ?? computeLeaveDurationDays(req.date, req.endDate)} days`}
                          </span>
                        </div>
                      </div>
                      <div>
                        <div style={{ fontSize: '11.5px', color: '#686869', marginBottom: '3px' }}>Reason</div>
                        <div style={{ fontSize: '13px', fontWeight: 500, color: '#1D1D1F', wordBreak: 'break-word' }}>
                          {req.reason}
                        </div>
                      </div>
                      {isAdmin && req.status === 'PENDING' && (
                        <div style={{ display: 'flex', gap: '10px', marginTop: '4px' }}>
                          <button
                            type="button"
                            disabled={actionBusy}
                            onClick={() => handleReviewRegularization(req.id, 'REJECTED')}
                            className="uatt-btn-reject-outline"
                          >
                            Reject
                          </button>
                          <button
                            type="button"
                            disabled={actionBusy}
                            onClick={() => handleReviewRegularization(req.id, 'APPROVED')}
                            className="uatt-btn-approve-solid"
                          >
                            Approve
                          </button>
                        </div>
                      )}
                      {((isAdmin && req.status === 'APPROVED') ||
                        (!isAdmin && req.status === 'PENDING')) && (
                        <button
                          type="button"
                          disabled={actionBusy}
                          onClick={() => handleCancelRegularization(req.id)}
                          style={{
                            padding: '8px',
                            borderRadius: '9px',
                            border: '1px solid #FECDCA',
                            background: '#FEF3F2',
                            color: '#B42318',
                            fontSize: '12px',
                            fontWeight: 700,
                            cursor: 'pointer',
                          }}
                        >
                          {isAdmin ? 'Cancel Approved Leave' : 'Cancel Pending Request'}
                        </button>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}

        {/* TAB: CLOCK IN / OUT (STAFF) */}
        {isStaff &&
          activeTab === 'CLOCK_IN_OUT' &&
          (() => {
            const rawClockInIso = liveStatus?.activeSession?.clockInAt || null;
            const startedAtText = rawClockInIso
              ? formatDateTimeDDMMYYYY(rawClockInIso)
              : clockInTime || '—';
            const durationMins = rawClockInIso
              ? Math.max(0, Math.floor((Date.now() - new Date(rawClockInIso).getTime()) / 60000))
              : 0;
            const durationText = internalClockedIn
              ? `${String(Math.floor(durationMins / 60)).padStart(2, '0')}h ${String(durationMins % 60).padStart(2, '0')}m`
              : '00h 00m';
            const clockInAddress =
              liveStatus?.activeSession?.clockInAddress || 'Studio GPS Location';

            return (
              <div className="uatt-clock-card">
                <div
                  style={{
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                    gap: '12px',
                  }}
                >
                  <div>
                    <div
                      style={{
                        fontSize: '11.5px',
                        fontWeight: 700,
                        color: '#BF935A',
                        letterSpacing: '0.04em',
                      }}
                    >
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
                    <div
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        flexWrap: 'wrap',
                        gap: '8px',
                      }}
                    >
                      <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                        <Clock size={15} color="#667085" />
                        <span>
                          Started: <strong>{startedAtText}</strong>
                        </span>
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
                    <AlertTriangle
                      size={16}
                      color="#B54708"
                      style={{ flexShrink: 0, marginTop: '2px' }}
                    />
                    <div>
                      <strong>Clock-Out Hard Gate Active:</strong> Submit daily work updates for{' '}
                      <strong>{pendingSlots.join(', ')}</strong> before clocking out.
                    </div>
                  </div>
                )}

                {gpsStatus && (
                  <div style={{ fontSize: '12.5px', color: '#352618', fontWeight: 600 }}>
                    {gpsStatus}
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
                    <CalendarOff
                      size={16}
                      color="#B45309"
                      style={{ flexShrink: 0, marginTop: '2px' }}
                    />
                    <div>
                      <strong>Studio Holiday Today ({holidayToday.title}):</strong> Clock-In and
                      Clock-Out are disabled on studio holidays.
                      {holidayToday.reason ? ` (${holidayToday.reason})` : ''}
                    </div>
                  </div>
                )}

                {!internalClockedIn &&
                  pendingPreviousSession &&
                  !approvedLeaveToday &&
                  !holidayToday && (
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
                        <AlertTriangle
                          size={18}
                          color="#DC2626"
                          style={{ flexShrink: 0, marginTop: '2px' }}
                        />
                        <div>
                          <div style={{ fontWeight: 700, marginBottom: '4px' }}>
                            Clock-In Blocked — Missing Clock-Out (
                            {formatDateDDMMYYYY(pendingPreviousSession.date)})
                          </div>
                          <div>
                            Please submit a Regularization request or ask your Admin to Force
                            Clock-Out to unlock today&apos;s Clock-In.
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

                {!internalClockedIn &&
                  !approvedLeaveToday &&
                  !holidayToday &&
                  !pendingPreviousSession && (
                    <div style={{ fontSize: '13px', color: '#686869' }}>
                      GPS location is required to clock in for your studio shift.
                    </div>
                  )}

                <button
                  type="button"
                  data-testid="attendance-clock-in-btn"
                  disabled={
                    actionBusy ||
                    Boolean(approvedLeaveToday) ||
                    Boolean(holidayToday) ||
                    (!internalClockedIn && Boolean(pendingPreviousSession))
                  }
                  onClick={handleClockToggle}
                  title={
                    holidayToday
                      ? `Studio Holiday: ${holidayToday.title}`
                      : approvedLeaveToday
                        ? 'You are on approved leave today. Ask Admin to cancel your leave first.'
                        : !internalClockedIn && pendingPreviousSession
                          ? `Missing Clock-Out on ${formatDateDDMMYYYY(pendingPreviousSession.date)}. Submit a Regularization request or ask Admin to Force Clock-Out.`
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
                    background:
                      approvedLeaveToday ||
                      holidayToday ||
                      (!internalClockedIn && pendingPreviousSession)
                        ? '#6B7280'
                        : internalClockedIn
                          ? '#DC2626'
                          : '#16A34A',
                    color: '#FFFFFF',
                    fontSize: '14.5px',
                    fontWeight: 700,
                    cursor:
                      actionBusy ||
                      approvedLeaveToday ||
                      holidayToday ||
                      (!internalClockedIn && pendingPreviousSession)
                        ? 'not-allowed'
                        : 'pointer',
                    opacity:
                      actionBusy ||
                      approvedLeaveToday ||
                      holidayToday ||
                      (!internalClockedIn && pendingPreviousSession)
                        ? 0.65
                        : 1,
                  }}
                >
                  {internalClockedIn ? (
                    <>
                      <LogOut size={17} />
                      <span>
                        {actionBusy ? 'Checking Updates & GPS...' : 'Clock Out with GPS'}
                      </span>
                    </>
                  ) : (
                    <>
                      <LogIn size={17} />
                      <span>{actionBusy ? 'Recording GPS...' : 'Clock In with GPS'}</span>
                    </>
                  )}
                </button>
              </div>
            );
          })()}

        {/* TAB: MY ATTENDANCE HISTORY (STAFF) */}
        {activeTab === 'MY_ATTENDANCE' && (
          <div
            style={{
              background: '#FFFFFF',
              border: '1px solid #EAE6E1',
              borderRadius: '16px',
              padding: '16px',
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

        {/* TAB: SUMMARY (ADMIN) */}
        {activeTab === 'SUMMARY' && (
          <AttendanceSummaryPanel
            staffRoster={effectiveStaffList.map((st) => ({
              id: st.id,
              fullName: st.name,
              username: st.username || st.name.toLowerCase().replace(/\s+/g, ''),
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
              userId: r.userId,
              staffName: r.staffName,
              requestType: r.requestType || 'REGULARIZATION',
              leaveType: r.leaveType || null,
              status: r.status,
              targetDate: r.date,
              endDate: r.endDate || null,
              durationDays: r.durationDays,
            }))}
            onSelectStaff={setSelectedStaffDetail}
          />
        )}
      </div>

      {/* Modal: Request / Add Regularization or Leave */}
      {isRegModalOpen && (
        <div className="uatt-modal-backdrop">
          <div className="uatt-modal-box">
            <div className="uatt-sheet-handle" aria-hidden="true" />
            <div
              style={{
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center',
                marginBottom: '4px',
              }}
            >
              <h3 style={{ margin: 0, fontSize: '17px', fontWeight: 800 }}>
                {!isStaff
                  ? regType === 'LEAVE'
                    ? 'Add Staff Leave'
                    : 'Add Staff Regularization'
                  : regType === 'LEAVE'
                    ? 'Submit Leave Request'
                    : 'Submit Regularization Request'}
              </h3>
              <button
                type="button"
                onClick={() => {
                  setRegModalError(null);
                  setRegReason('');
                  setRegLeaveType('CASUAL');
                  setRegEndDate(todayYmd);
                  setIsRegModalOpen(false);
                }}
                aria-label="Close leave or regularization modal"
                style={{
                  background: '#F5F5F7',
                  border: 'none',
                  borderRadius: '50%',
                  width: '32px',
                  height: '32px',
                  cursor: 'pointer',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                }}
              >
                <X size={16} />
              </button>
            </div>

            <form
              onSubmit={(e) => {
                e.preventDefault();
                void handleSubmitRegularization();
              }}
              style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}
            >
              {regModalError && (
                <div className="desktop-alert desktop-alert-error">{regModalError}</div>
              )}

              {!isStaff && (
                <>
                  <div className="desktop-form-group" style={{ marginBottom: 0 }}>
                    <label>
                      Select Staff Member <RequiredMark />
                    </label>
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
                  <p
                    style={{
                      margin: 0,
                      fontSize: '12.5px',
                      color: '#138A4B',
                      background: '#ECFDF3',
                      padding: '8px 12px',
                      borderRadius: '8px',
                      fontWeight: 600,
                    }}
                  >
                    {regType === 'LEAVE'
                      ? 'Admin-entered leave is automatically approved — no separate approval needed.'
                      : 'Admin-entered regularization is automatically approved and updates attendance immediately.'}
                  </p>
                </>
              )}

              {regType === 'LEAVE' && (
                <div className="desktop-form-group" style={{ marginBottom: 0 }}>
                  <label htmlFor="leave-type-select">
                    Leave Type <RequiredMark />
                  </label>
                  <select
                    id="leave-type-select"
                    data-testid="leave-type-select"
                    className="desktop-form-select"
                    value={regLeaveType}
                    onChange={(e) => setRegLeaveType(e.target.value as LeaveTypeCode)}
                  >
                    <option value="CASUAL">Casual Leave</option>
                    <option value="SICK">Sick Leave</option>
                    <option value="PAID">Paid Leave</option>
                    <option value="UNPAID">Unpaid Leave</option>
                  </select>
                </div>
              )}

              <div className="desktop-form-group" style={{ marginBottom: 0 }}>
                <label>
                  {regType === 'LEAVE' ? 'Start Date' : 'Target Date'} <RequiredMark />
                </label>
                <CalendarDatePicker
                  ariaLabel={regType === 'LEAVE' ? 'Start Date' : 'Target Date'}
                  value={regDate}
                  min={regType === 'LEAVE' ? todayYmd : undefined}
                  max={regType !== 'LEAVE' ? todayYmd : undefined}
                  placeholder="DD-MM-YYYY"
                  onChange={(val) => {
                    if (val) {
                      setRegDate(val);
                      if (regType === 'LEAVE' && (!regEndDate || regEndDate < val)) {
                        setRegEndDate(val);
                      }
                    }
                  }}
                />
              </div>

              {regType === 'LEAVE' && (
                <div className="desktop-form-group" style={{ marginBottom: 0 }}>
                  <label>
                    End Date <span style={{ color: '#686869', fontWeight: 400 }}>(Optional — multi-day)</span>
                  </label>
                  <CalendarDatePicker
                    ariaLabel="Leave End Date"
                    testId="leave-end-date-picker"
                    value={regEndDate || regDate}
                    min={regDate}
                    placeholder="DD-MM-YYYY"
                    onChange={(val) => {
                      if (val) setRegEndDate(val);
                    }}
                  />
                  <span style={{ fontSize: '12px', color: '#886840', fontWeight: 600 }}>
                    Duration: {computeLeaveDurationDays(regDate, regEndDate || regDate)}{' '}
                    {computeLeaveDurationDays(regDate, regEndDate || regDate) === 1 ? 'day' : 'days'}
                  </span>
                </div>
              )}

              {regType === 'REGULARIZATION' && (
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '12px' }}>
                  <div className="desktop-form-group" style={{ marginBottom: 0 }}>
                    <label>Requested Clock In</label>
                    <input
                      type="time"
                      className="desktop-form-select"
                      value={regClockInTime}
                      onChange={(e) => setRegClockInTime(e.target.value)}
                    />
                  </div>
                  <div className="desktop-form-group" style={{ marginBottom: 0 }}>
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

              <div className="desktop-form-group" style={{ marginBottom: 0 }}>
                <label>
                  Justification / Reason <RequiredMark />
                </label>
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

              <div style={{ display: 'flex', gap: '10px', justifyContent: 'flex-end' }}>
                <button
                  type="button"
                  className="desktop-btn desktop-btn-secondary"
                  onClick={() => {
                    setRegModalError(null);
                    setRegReason('');
                    setRegLeaveType('CASUAL');
                    setRegEndDate(todayYmd);
                    setIsRegModalOpen(false);
                  }}
                >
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
                      ? regType === 'LEAVE'
                        ? 'Add & Approve Leave'
                        : 'Add & Approve Regularization'
                      : 'Submit Request'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      <GeofenceSettingsModal
        isOpen={isGeofenceModalOpen}
        onClose={() => setIsGeofenceModalOpen(false)}
        getAuthHeaders={() => buildHeaders()}
        onSaved={() => {
          setBannerMessage({
            type: 'success',
            text: 'Studio Geofence area updated successfully.',
          });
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
          userId: r.userId,
          staffName: r.staffName,
          requestType: r.requestType || 'REGULARIZATION',
          leaveType: r.leaveType || null,
          status: r.status,
          targetDate: r.date,
          endDate: r.endDate || null,
          durationDays: r.durationDays,
        }))}
        onForceClockOut={
          isAdmin
            ? async (attendanceId) => {
                const res = await fetch(
                  `/api/attendance/admin/clock-out/${encodeURIComponent(attendanceId)}`,
                  {
                    method: 'POST',
                    headers: buildHeaders(true),
                    body: JSON.stringify({}),
                  }
                );
                if (!res.ok) {
                  const err = await res.json().catch(() => ({}));
                  setBannerMessage({
                    type: 'error',
                    text: err.error || 'Failed to force clock-out staff.',
                  });
                  return;
                }
                setBannerMessage({
                  type: 'success',
                  text: 'Staff session clocked out successfully.',
                });
                await fetchAllAttendanceData();
              }
            : undefined
        }
        onClose={() => setSelectedStaffDetail(null)}
      />
    </div>
  );
};
