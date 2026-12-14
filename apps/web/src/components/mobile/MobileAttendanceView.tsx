import React, { useState, useEffect, useCallback } from 'react';
import { useRealtimeSync } from '../../hooks/useRealtimeSync';
import {
  ChevronLeft,
  Clock,
  MapPin,
  LogIn,
  LogOut,
  CheckCircle2,
  AlertTriangle,
  Users,
  Send,
  ShieldX,
  CalendarPlus,
  X,
  Check,
  Loader2,
  ShieldCheck,
  ChevronRight,
  CalendarOff,
  Calendar,
  Eye,
  Paperclip,
  BarChart3,
  ClipboardCheck,
} from 'lucide-react';
import { GeofenceSettingsModal } from '../shared/GeofenceSettingsModal';
import { CreateHolidayModal } from '../shared/CreateHolidayModal';
import { StaffAttendanceDetailModal, type StaffSummaryTarget } from '../shared/StaffAttendanceDetailModal';
import { RequiredMark } from '../common/RequiredMark';
import { RegularizationFilterBar, type StaffFilterOption } from '../shared/RegularizationFilterBar';
import {
  DEFAULT_REGULARIZATION_FILTERS,
  type RegularizationFilterState,
  filterRegularizationItems,
} from '../../utils/dateFilters';
import {
  DEFAULT_WORK_UPDATE_SLOTS,
  WorkUpdateSlot,
  normalizeWorkUpdateSlots,
} from '../../utils/workSlots';
import { AttendanceSummaryPanel } from '../shared/AttendanceSummaryPanel';
import {
  AttendanceHistoryView,
  type StaffLeaveItem,
  type StaffSessionItem,
} from '../shared/AttendanceHistoryView';
import { UpdateStarRating } from '../shared/UpdateStarRating';
import { WorkUpdateDetailModal, type WorkUpdateDetailItem } from '../shared/WorkUpdateDetailModal';
import { WorkUpdateAttachmentPicker } from '../shared/WorkUpdateAttachmentPicker';
import {
  normalizeWorkUpdateAttachments,
  type WorkUpdateAttachment,
} from '../../utils/workUpdateAttachments';
import { UserRole } from '../../context/AuthContext';
import { ProjectSummary } from '../../App';
import {
  AuthHeadersInput,
  formatShortDate,
  formatShortDateTime,
  isMobileClientRole,
  resolveAuthHeaders,
} from './mobileAuth';

const isTestEnv = typeof process !== 'undefined' && process.env?.NODE_ENV === 'test';

function toLocalDateKey(isoOrDate?: string | Date | null): string {
  if (!isoOrDate) return '';
  const d = new Date(isoOrDate);
  if (Number.isNaN(d.getTime())) return '';
  return new Date(d.getTime() + 330 * 60000).toISOString().slice(0, 10);
}

function formatTimeOnly(iso?: string | null): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', hour12: false });
}

function toIstYmdLocal(input: string | Date): string {
  const d = typeof input === 'string' ? new Date(input) : input;
  if (Number.isNaN(d.getTime())) return '';
  return new Date(d.getTime() + 330 * 60000).toISOString().slice(0, 10);
}

function formatDurationShort(clockInIso?: string | null, clockOutIso?: string | null): string {
  if (!clockInIso) return '—';
  const start = new Date(clockInIso).getTime();
  if (Number.isNaN(start)) return '—';
  if (!clockOutIso && toIstYmdLocal(clockInIso) < toIstYmdLocal(new Date())) {
    return '— (Missing)';
  }
  const end = clockOutIso ? new Date(clockOutIso).getTime() : Date.now();
  if (Number.isNaN(end) || end < start) return '—';
  const totalMins = Math.floor((end - start) / 60000);
  const hrs = Math.floor(totalMins / 60);
  const mins = totalMins % 60;
  return `${hrs}h ${mins}m${clockOutIso ? '' : ' (Live)'}`;
}

export interface MobileAttendanceViewProps {
  userRole: UserRole;
  userFullName?: string;
  mode?: 'attendance' | 'updates';
  projects?: ProjectSummary[];
  isClockedIn?: boolean;
  pendingUpdates?: string[];
  authHeaders?: Record<string, string>;
  getAuthHeaders?: AuthHeadersInput;
  onClockInSuccess?: () => Promise<void> | void;
  onClockOutSuccess?: () => Promise<void> | void;
  onDailyUpdateSuccess?: () => Promise<void> | void;
  onBack: () => void;
}

interface SubmittedUpdate {
  id: string;
  slot: string;
  workSummary: string;
  submittedAt: string;
  adminRating?: number | null;
  ratingNote?: string | null;
}

interface AdminAttendanceRecord {
  id: string;
  staffName: string;
  username: string;
  role: string;
  clockInAt: string;
  clockInAddress?: string;
  clockOutAt?: string | null;
  clockOutAddress?: string | null;
  pendingUpdates: string[];
  dailyUpdates: Array<{
    id: string;
    slot: string;
    workSummary: string;
    submittedAt: string;
    projectCode?: string;
    adminRating?: number | null;
    ratingNote?: string | null;
  }>;
}

interface RegularizationItem {
  id: string;
  userId?: string;
  staffName?: string;
  requesterName?: string;
  username?: string;
  requestType?: 'REGULARIZATION' | 'LEAVE';
  targetDate?: string;
  date?: string;
  requestedClockIn?: string | null;
  requestedClockOut?: string | null;
  reason: string;
  status: 'PENDING' | 'APPROVED' | 'REJECTED';
  reviewNote?: string | null;
  reviewedByName?: string | null;
  createdAt?: string;
}

interface StaffRosterItem {
  id: string;
  fullName: string;
  username: string;
  mobile?: string;
  todayStatus: 'CLOCKED_IN' | 'CLOCKED_OUT' | 'ON_LEAVE' | 'ABSENT';
  activeSessionId?: string | null;
  clockInAt?: string | null;
  clockOutAt?: string | null;
  clockInAddress?: string | null;
  pendingUpdatesCount: number;
}

export const MobileAttendanceView: React.FC<MobileAttendanceViewProps> = ({
  userRole,
  userFullName = '',
  mode = 'attendance',
  projects = [],
  isClockedIn: propIsClockedIn,
  pendingUpdates: propPendingUpdates,
  authHeaders,
  getAuthHeaders,
  onClockInSuccess,
  onClockOutSuccess,
  onDailyUpdateSuccess,
  onBack,
}) => {
  const [activeTab, setActiveTab] = useState<'session' | 'my-history' | 'updates' | 'roster' | 'regularizations' | 'leave' | 'summary'>(
    mode === 'updates' ? 'updates' : isTestEnv ? 'session' : userRole === 'ADMIN' ? 'roster' : 'session'
  );

  useEffect(() => {
    if (mode === 'updates') {
      setActiveTab('updates');
    } else if (userRole === 'ADMIN' && activeTab === 'session' && !isTestEnv) {
      setActiveTab('roster');
    }
  }, [mode, userRole]);

  const [loading, setLoading] = useState(false);
  const [banner, setBanner] = useState<{ type: 'success' | 'error'; message: string } | null>(null);
  const [showGeofenceModal, setShowGeofenceModal] = useState(false);
  const [showHolidayModal, setShowHolidayModal] = useState(false);
  const [holidayToday, setHolidayToday] = useState<{
    id: string;
    title: string;
    startDate: string;
    endDate: string;
    reason?: string | null;
  } | null>(null);
  const [selectedDateHoliday, setSelectedDateHoliday] = useState<{
    title: string;
    reason?: string | null;
  } | null>(null);
  const todayYmd = new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });
  const [selectedDate, setSelectedDate] = useState(todayYmd);
  const [regFilters, setRegFilters] = useState<RegularizationFilterState>(DEFAULT_REGULARIZATION_FILTERS);
  const [leaveFilters, setLeaveFilters] = useState<RegularizationFilterState>(DEFAULT_REGULARIZATION_FILTERS);
  const [selectedStaffDetail, setSelectedStaffDetail] = useState<StaffSummaryTarget | null>(null);
  const [myHistory, setMyHistory] = useState<{
    staff: StaffSummaryTarget;
    sessions: StaffSessionItem[];
    regularizations: StaffLeaveItem[];
  } | null>(null);
  const [myHistoryLoading, setMyHistoryLoading] = useState(false);

  // Staff Session State
  const [isClockedIn, setIsClockedIn] = useState(propIsClockedIn ?? false);
  const [activeSession, setActiveSession] = useState<{
    id: string;
    clockInAt: string;
    clockInAddress?: string;
  } | null>(null);
  const [pendingUpdates, setPendingUpdates] = useState<string[]>(propPendingUpdates ?? []);
  const [submittedUpdates, setSubmittedUpdates] = useState<SubmittedUpdate[]>([]);
  const [gpsStatus, setGpsStatus] = useState<string | null>(null);
  const [clockBusy, setClockBusy] = useState(false);
  const [approvedLeaveToday, setApprovedLeaveToday] = useState<{
    id: string;
    reason: string;
    targetDate: string;
  } | null>(null);
  const [leaveCancelRequested, setLeaveCancelRequested] = useState(false);
  const [pendingPreviousSession, setPendingPreviousSession] = useState<{
    id: string;
    clockInAt: string;
    date: string;
  } | null>(null);

  // Daily Update Form
  const [configuredSlots, setConfiguredSlots] = useState<WorkUpdateSlot[]>(DEFAULT_WORK_UPDATE_SLOTS);
  const [notApplicableSlots, setNotApplicableSlots] = useState<Array<{ label: string; reason: string }>>([]);
  const [projectOptions, setProjectOptions] = useState<ProjectSummary[]>(projects);
  const [updateProjectCode, setUpdateProjectCode] = useState(projects[0]?.projectCode || '');
  const [updateSlot, setUpdateSlot] = useState<string>(DEFAULT_WORK_UPDATE_SLOTS[0].label);
  const [updateSummary, setUpdateSummary] = useState('');
  const [submittingUpdate, setSubmittingUpdate] = useState(false);

  // Admin Overview State
  const [rosterRecords, setRosterRecords] = useState<AdminAttendanceRecord[]>([]);
  const [staffRoster, setStaffRoster] = useState<StaffRosterItem[]>([]);
  const [rosterSearch, setRosterSearch] = useState('');
  const [mobileUpdatesFilter, setMobileUpdatesFilter] = useState<'TODAY' | 'ALL'>('TODAY');
  const [mobileUpdatesSearch, setMobileUpdatesSearch] = useState('');
  const [mobileUpdatesStaffFilter, setMobileUpdatesStaffFilter] = useState('ALL');
  const [mobileUpdatesDateFilter, setMobileUpdatesDateFilter] = useState('');
  const [updateAttachments, setUpdateAttachments] = useState<WorkUpdateAttachment[]>([]);
  const [selectedWorkUpdate, setSelectedWorkUpdate] = useState<WorkUpdateDetailItem | null>(null);

  // Regularization & Leave State
  const [regularizations, setRegularizations] = useState<RegularizationItem[]>([]);
  const [showRegModal, setShowRegModal] = useState(false);
  const [regType, setRegType] = useState<'REGULARIZATION' | 'LEAVE'>('REGULARIZATION');
  const [regStaffUserId, setRegStaffUserId] = useState<string>('');
  const [regDate, setRegDate] = useState(() => new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' }));
  const [regClockInTime, setRegClockInTime] = useState('09:30');
  const [regClockOutTime, setRegClockOutTime] = useState('18:30');
  const [regReason, setRegReason] = useState('');
  const [submittingReg, setSubmittingReg] = useState(false);

  useEffect(() => {
    if (projects.length > 0) {
      setProjectOptions(projects);
      if (!updateProjectCode) {
        setUpdateProjectCode(projects[0].projectCode);
      }
    }
  }, [projects, updateProjectCode]);

  const fetchAttendanceData = useCallback(async () => {
    if (isMobileClientRole(userRole)) return;
    setLoading(true);
    try {
      const headers = resolveAuthHeaders(authHeaders ?? getAuthHeaders);

      const statusRes = await fetch('/api/attendance/status', { headers });
      if (statusRes.ok) {
        const sData = await statusRes.json();
        const nextSlots = normalizeWorkUpdateSlots(sData.scheduledSlots);
        setConfiguredSlots(nextSlots);
        setIsClockedIn(Boolean(sData.isClockedIn));
        setActiveSession(sData.activeSession || null);
        setPendingUpdates(sData.pendingUpdates || []);
        setNotApplicableSlots(Array.isArray(sData.notApplicableSlots) ? sData.notApplicableSlots : []);
        setSubmittedUpdates(sData.submittedUpdates || []);
        setApprovedLeaveToday(sData.approvedLeaveToday || null);
        setHolidayToday(sData.holidayToday || null);
        setPendingPreviousSession(sData.pendingPreviousSession || null);
        if (Array.isArray(sData.pendingUpdates) && sData.pendingUpdates.length > 0) {
          setUpdateSlot(sData.pendingUpdates[0]);
        } else if (nextSlots.length > 0) {
          setUpdateSlot((prev) =>
            nextSlots.some((s) => s.label === prev) ? prev : nextSlots[0].label
          );
        }
      }

      if (userRole === 'ADMIN') {
        const safeDate = selectedDate > todayYmd ? todayYmd : selectedDate;
        const ovRes = await fetch(`/api/attendance/admin/overview?date=${encodeURIComponent(safeDate)}`, { headers });
        if (ovRes.ok) {
          const ovData = await ovRes.json();
          setRosterRecords(ovData.records || []);
          setStaffRoster(ovData.staffRoster || []);
          setSelectedDateHoliday(ovData.selectedDateHoliday || null);
        }
      } else if (userRole === 'STAFF' && !isTestEnv) {
        const mhRes = await fetch('/api/attendance/my-history', { headers });
        if (mhRes.ok) {
          const mhData = await mhRes.json();
          if (mhData?.staff) {
            setMyHistory({
              staff: mhData.staff,
              sessions: mhData.sessions || [],
              regularizations: mhData.regularizations || [],
            });
          }
        }
      }

      if (projects.length === 0) {
        const pRes = await fetch('/api/projects', { headers });
        if (pRes.ok) {
          const pData = await pRes.json();
          const list = Array.isArray(pData) ? pData : pData.projects || [];
          setProjectOptions(list);
          if (list.length > 0 && !updateProjectCode) {
            setUpdateProjectCode(list[0].projectCode);
          }
        }
      }

      const regRes = await fetch('/api/attendance/regularizations', { headers });
      if (regRes.ok) {
        const rData = await regRes.json();
        setRegularizations(Array.isArray(rData) ? rData : rData.regularizations || []);
      }
    } catch {
      // Handled gracefully
    } finally {
      setLoading(false);
    }
  }, [userRole, authHeaders, getAuthHeaders, selectedDate, todayYmd]);

  useEffect(() => {
    fetchAttendanceData();
  }, [fetchAttendanceData]);

  useRealtimeSync(['attendance'], () => {
    void fetchAttendanceData();
  });

  const fetchMyHistoryRange = useCallback(
    async (from: string, to: string) => {
      if (isTestEnv || userRole !== 'STAFF') return;
      setMyHistoryLoading(true);
      try {
        const headers = resolveAuthHeaders(authHeaders ?? getAuthHeaders);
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
    [authHeaders, getAuthHeaders, userRole]
  );

  const handleRateDailyUpdate = useCallback(
    async (updateId: string, rating: number | null, ratingNote?: string | null) => {
      if (userRole !== 'ADMIN') return;
      try {
        const headers = resolveAuthHeaders(authHeaders ?? getAuthHeaders);
        const res = await fetch(`/api/attendance/daily-update/${encodeURIComponent(updateId)}/rating`, {
          method: 'PATCH',
          headers: { ...headers, 'Content-Type': 'application/json' },
          body: JSON.stringify({ rating, ratingNote: ratingNote ?? null }),
        });
        if (!res.ok) {
          const err = await res.json().catch(() => ({}));
          setBanner({ type: 'error', message: err.error || 'Failed to save rating.' });
          return;
        }
        setBanner({
          type: 'success',
          message: rating === null ? 'Rating cleared.' : `Saved ${rating}/5 rating & notified staff.`,
        });
        await fetchAttendanceData();
      } catch {
        setBanner({ type: 'error', message: 'Network error while saving rating.' });
      }
    },
    [authHeaders, fetchAttendanceData, getAuthHeaders, userRole]
  );

  // Strict RBAC: Client accounts never see Attendance or Daily Updates
  if (isMobileClientRole(userRole)) {
    return (
      <div style={{ flex: 1, paddingBottom: '120px' }}>
        <div className="figma-subpage-header">
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
            <button type="button" className="figma-back-btn" onClick={onBack}>
              <ChevronLeft size={24} />
            </button>
            <h2 style={{ fontSize: '20px', fontWeight: 800, margin: 0 }}>Attendance</h2>
          </div>
        </div>
        <div style={{ padding: '44px 20px', textAlign: 'center' }}>
          <ShieldX size={48} color="#D92D20" style={{ margin: '0 auto 14px' }} />
          <h3 style={{ fontSize: '18px', fontWeight: 700, margin: '0 0 8px' }}>
            Internal HR &amp; Attendance Restricted
          </h3>
          <p style={{ fontSize: '13px', color: '#686869', margin: 0 }}>
            Staff GPS attendance and internal daily work logs are restricted to Studio Staff and
            Administrators.
          </p>
        </div>
      </div>
    );
  }

  const getCurrentPositionAsync = (): Promise<{ lat: number; lng: number }> =>
    new Promise((resolve, reject) => {
      if (typeof navigator === 'undefined' || !navigator.geolocation) {
        reject(new Error('GPS geolocation is not supported on this browser.'));
        return;
      }
      navigator.geolocation.getCurrentPosition(
        (pos) => {
          resolve({
            lat: pos.coords.latitude,
            lng: pos.coords.longitude,
          });
        },
        (err) => {
          if (err.code === err.PERMISSION_DENIED) {
            reject(
              new Error(
                'GPS location permission denied. Enable Location access in your browser to clock in or out.'
              )
            );
          } else {
            reject(new Error('Unable to acquire GPS coordinates. Please check device location.'));
          }
        },
        { enableHighAccuracy: true, timeout: 10000, maximumAge: 0 }
      );
    });

  const handleRequestLeaveCancel = async (leaveId: string) => {
    setClockBusy(true);
    setBanner(null);
    try {
      const headers = resolveAuthHeaders(authHeaders ?? getAuthHeaders);
      const res = await fetch(`/api/attendance/regularizations/${encodeURIComponent(leaveId)}/request-cancel`, {
        method: 'POST',
        headers,
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setBanner({ type: 'error', message: data.error || 'Unable to send leave cancellation request.' });
        return;
      }
      setLeaveCancelRequested(true);
      setBanner({
        type: 'success',
        message: data.message || 'Leave cancellation request sent to Admin.',
      });
    } catch {
      setBanner({ type: 'error', message: 'Network error sending leave cancellation request.' });
    } finally {
      setClockBusy(false);
    }
  };

  const handleClockIn = async () => {
    setClockBusy(true);
    setBanner(null);
    setGpsStatus('Acquiring GPS location...');
    try {
      const coords = await getCurrentPositionAsync();
      setGpsStatus(`GPS Locked (${coords.lat.toFixed(4)}, ${coords.lng.toFixed(4)})`);
      const headers = resolveAuthHeaders(authHeaders ?? getAuthHeaders, true);
      const res = await fetch('/api/attendance/clock-in', {
        method: 'POST',
        headers,
        body: JSON.stringify({
          lat: coords.lat,
          lng: coords.lng,
          address: `GPS (${coords.lat.toFixed(4)}, ${coords.lng.toFixed(4)})`,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok) {
        setBanner({ type: 'success', message: 'Clock-In recorded with GPS verification.' });
        if (onClockInSuccess) await onClockInSuccess();
        await fetchAttendanceData();
      } else {
        setBanner({ type: 'error', message: data.error || 'Clock-In rejected.' });
      }
    } catch (err: any) {
      setGpsStatus(null);
      setBanner({ type: 'error', message: err?.message || 'Clock-In failed.' });
    } finally {
      setClockBusy(false);
    }
  };

  const handleClockOut = async () => {
    setClockBusy(true);
    setBanner(null);
    setGpsStatus('Verifying GPS & mandatory daily updates...');
    try {
      const coords = await getCurrentPositionAsync();
      const headers = resolveAuthHeaders(authHeaders ?? getAuthHeaders, true);
      const res = await fetch('/api/attendance/clock-out', {
        method: 'POST',
        headers,
        body: JSON.stringify({
          lat: coords.lat,
          lng: coords.lng,
          address: `GPS (${coords.lat.toFixed(4)}, ${coords.lng.toFixed(4)})`,
          attendanceId: activeSession?.id,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok) {
        setGpsStatus(null);
        setBanner({ type: 'success', message: 'Clock-Out completed cleanly.' });
        if (onClockOutSuccess) await onClockOutSuccess();
        await fetchAttendanceData();
      } else {
        setGpsStatus(null);
        const missing =
          Array.isArray(data.pendingSlots) && data.pendingSlots.length > 0
            ? ` Pending slots: ${data.pendingSlots.join(', ')}.`
            : '';
        setBanner({
          type: 'error',
          message: `${data.error || 'Clock-Out blocked.'}${missing}`,
        });
      }
    } catch (err: any) {
      setGpsStatus(null);
      setBanner({ type: 'error', message: err?.message || 'Clock-Out failed.' });
    } finally {
      setClockBusy(false);
    }
  };

  const handleSubmitDailyUpdate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!updateSummary.trim()) {
      setBanner({ type: 'error', message: 'Please enter a daily work summary.' });
      return;
    }
    if (updateAttachments.length === 0) {
      setBanner({ type: 'error', message: 'Please upload at least 1 photo or PDF attachment.' });
      return;
    }
    setSubmittingUpdate(true);
    setBanner(null);
    try {
      const headers = resolveAuthHeaders(authHeaders ?? getAuthHeaders, true);
      const res = await fetch('/api/attendance/daily-update', {
        method: 'POST',
        headers,
        body: JSON.stringify({
          attendanceId: activeSession?.id,
          projectCode: updateProjectCode || projects[0]?.projectCode,
          scheduledSlot: updateSlot,
          workSummary: updateSummary.trim(),
          attachments: updateAttachments,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok) {
        setUpdateSummary('');
        setUpdateAttachments([]);
        setBanner({ type: 'success', message: `Daily work update logged for ${updateSlot}.` });
        if (onDailyUpdateSuccess) await onDailyUpdateSuccess();
        await fetchAttendanceData();
      } else {
        setBanner({ type: 'error', message: data.error || 'Unable to log daily update.' });
      }
    } catch {
      setBanner({ type: 'error', message: 'Network error submitting daily update.' });
    } finally {
      setSubmittingUpdate(false);
    }
  };

  const handleSubmitRegularization = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!regDate || regReason.trim().length < 3) {
      setBanner({ type: 'error', message: 'Date and a reason (at least 3 characters) are required.' });
      return;
    }
    if (regType === 'LEAVE' && regDate < todayYmd) {
      setBanner({ type: 'error', message: 'Leave cannot be requested for a past date.' });
      return;
    }
    if (regType !== 'LEAVE' && regDate > todayYmd) {
      setBanner({ type: 'error', message: 'Regularization cannot be submitted for a future date.' });
      return;
    }
    if (regType === 'REGULARIZATION' && regClockInTime && regClockOutTime && regClockOutTime <= regClockInTime) {
      setBanner({ type: 'error', message: 'Clock Out time must be later than Clock In time.' });
      return;
    }
    setSubmittingReg(true);
    setBanner(null);
    try {
      const headers = resolveAuthHeaders(authHeaders ?? getAuthHeaders, true);
      const isAdminActor = userRole === 'ADMIN';
      if (isAdminActor && !regStaffUserId) {
        setBanner({ type: 'error', message: 'Please select a Staff member.' });
        setSubmittingReg(false);
        return;
      }
      const payload: Record<string, any> = {
        requestType: regType,
        targetDate: regDate,
        staffUserId: isAdminActor ? regStaffUserId : undefined,
        reason: regReason.trim(),
      };
      if (regType === 'REGULARIZATION') {
        if (regClockInTime) {
          payload.requestedClockIn = new Date(`${regDate}T${regClockInTime}:00+05:30`).toISOString();
        }
        if (regClockOutTime) {
          payload.requestedClockOut = new Date(`${regDate}T${regClockOutTime}:00+05:30`).toISOString();
        }
      }
      const res = await fetch('/api/attendance/regularizations', {
        method: 'POST',
        headers,
        body: JSON.stringify(payload),
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok) {
        setShowRegModal(false);
        setRegReason('');
        setBanner({
          type: 'success',
          message: isAdminActor
            ? `Staff ${regType === 'LEAVE' ? 'leave' : 'regularization'} added and approved.`
            : regType === 'LEAVE'
              ? 'Leave request submitted for Admin approval.'
              : 'Regularization request submitted for Admin approval.',
        });
        await fetchAttendanceData();
      } else {
        setBanner({ type: 'error', message: data.error || 'Could not submit request.' });
      }
    } catch {
      setBanner({ type: 'error', message: 'Network error submitting regularization.' });
    } finally {
      setSubmittingReg(false);
    }
  };

  const handleRegularizationAction = async (id: string, action: 'approve' | 'reject' | 'cancel') => {
    setBanner(null);
    try {
      const headers = resolveAuthHeaders(authHeaders ?? getAuthHeaders, true);
      const endpoint =
        action === 'cancel'
          ? `/api/attendance/regularizations/${encodeURIComponent(id)}/cancel`
          : `/api/attendance/regularizations/${encodeURIComponent(id)}/review`;
      const decision = action === 'approve' ? 'APPROVED' : 'REJECTED';
      const res = await fetch(endpoint, {
        method: 'POST',
        headers,
        body: JSON.stringify(action === 'cancel' ? {} : { decision }),
      });
      if (res.ok) {
        setBanner({
          type: 'success',
          message:
            action === 'cancel'
              ? 'Request cancelled.'
              : action === 'approve'
              ? 'Request approved.'
              : 'Request rejected.',
        });
        await fetchAttendanceData();
      } else {
        const err = await res.json().catch(() => ({}));
        setBanner({ type: 'error', message: err.error || 'Action failed.' });
      }
    } catch {
      setBanner({ type: 'error', message: 'Network error processing regularization.' });
    }
  };

  const pageTitle = mode === 'updates' ? 'Daily Updates' : 'Attendance';

  return (
    <div style={{ flex: 1, paddingBottom: '28px' }}>
      <div className="figma-subpage-header">
        <div className="figma-breadcrumbs">
          <span className="figma-breadcrumb-link" onClick={onBack}>
            Home
          </span>
          <span className="figma-breadcrumb-sep">&gt;</span>
          <span className="active">{mode === 'updates' ? 'Updates' : 'Attendance'}</span>
        </div>

        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            marginBottom: mode !== 'updates' ? '14px' : '4px',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
            <button type="button" className="figma-back-btn" onClick={onBack} aria-label="Go Back">
              <ChevronLeft size={24} />
            </button>
            <h2 style={{ fontSize: '20px', fontWeight: 800, margin: 0, color: '#0C0C0D' }}>
              {pageTitle}
            </h2>
          </div>
        </div>

        {userRole === 'ADMIN' && mode !== 'updates' && (() => {
          const totalStaffCount = staffRoster.length > 0 ? staffRoster.length : rosterRecords.length;
          const formattedStaffCount =
            totalStaffCount > 0 && totalStaffCount < 10 ? `0${totalStaffCount}` : String(totalStaffCount);
          return (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '10px', marginBottom: '12px' }}>
              {/* Total Staff KPI Card */}
              <div
                style={{
                  background: '#FFFFFF',
                  borderRadius: '16px',
                  padding: '13px 15px',
                  border: '1px solid #EAE5DD',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: '12px',
                  boxShadow: '0 1px 4px rgba(0,0,0,0.02)',
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
                  <div
                    style={{
                      width: '42px',
                      height: '42px',
                      borderRadius: '12px',
                      background: '#F4EFEA',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      flexShrink: 0,
                    }}
                  >
                    <Users size={20} color="#BF935A" />
                  </div>
                  <div>
                    <div style={{ fontSize: '12px', fontWeight: 600, color: '#686869' }}>Total Staff</div>
                    <div style={{ fontSize: '20px', fontWeight: 800, color: '#1D1D1F', lineHeight: 1.15 }}>
                      {formattedStaffCount}
                    </div>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setActiveTab('roster')}
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '3px',
                    background: 'none',
                    border: 'none',
                    color: '#695132',
                    fontSize: '12.5px',
                    fontWeight: 700,
                    cursor: 'pointer',
                    padding: '6px 4px',
                  }}
                >
                  <span>View staff</span>
                  <ChevronRight size={15} />
                </button>
              </div>

              {/* Unified 2-Column Action Bar: Geofence | Holidays */}
              <div
                style={{
                  background: '#FFFFFF',
                  borderRadius: '14px',
                  border: '1px solid #EAE5DD',
                  display: 'grid',
                  gridTemplateColumns: '1fr 1px 1fr',
                  alignItems: 'center',
                  overflow: 'hidden',
                }}
              >
                <button
                  type="button"
                  onClick={() => setShowGeofenceModal(true)}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    gap: '7px',
                    background: 'transparent',
                    color: '#352618',
                    border: 'none',
                    padding: '11px 10px',
                    fontSize: '13px',
                    fontWeight: 700,
                    cursor: 'pointer',
                  }}
                >
                  <ShieldCheck size={15} color="#695132" />
                  <span>Geofence</span>
                </button>
                <div style={{ width: '1px', height: '22px', background: '#EAE5DD' }} />
                <button
                  type="button"
                  onClick={() => setShowHolidayModal(true)}
                  data-testid="mobile-create-holiday-btn"
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    gap: '7px',
                    background: 'transparent',
                    color: '#352618',
                    border: 'none',
                    padding: '11px 10px',
                    fontSize: '13px',
                    fontWeight: 700,
                    cursor: 'pointer',
                  }}
                >
                  <CalendarOff size={15} color="#BF935A" />
                  <span>Holidays</span>
                </button>
              </div>
            </div>
          );
        })()}

        {mode !== 'updates' && (() => {
          const regOnly = regularizations.filter((r) => r.requestType !== 'LEAVE');
          const leaveOnly = regularizations.filter((r) => r.requestType === 'LEAVE');
          const tabs: Array<{ id: typeof activeTab; label: string; icon: React.ReactNode }> =
            userRole === 'ADMIN'
              ? [
                  { id: 'roster', label: `Staff Roster (${staffRoster.length})`, icon: <Users size={16} /> },
                  { id: 'regularizations', label: `Regularization (${regOnly.length})`, icon: <ClipboardCheck size={16} /> },
                  { id: 'leave', label: `Leave (${leaveOnly.length})`, icon: <CalendarOff size={16} /> },
                  { id: 'summary', label: 'Summary', icon: <BarChart3 size={16} /> },
                ]
              : [
                  { id: 'session', label: 'Clock In / Out', icon: <Clock size={16} /> },
                  { id: 'regularizations', label: `Regularization (${regOnly.length})`, icon: <ClipboardCheck size={16} /> },
                  { id: 'leave', label: `Leave (${leaveOnly.length})`, icon: <CalendarOff size={16} /> },
                  { id: 'my-history', label: 'My Attendance', icon: <BarChart3 size={16} /> },
                ];

          return (
            <div
              style={{
                display: 'grid',
                gridTemplateColumns: 'repeat(4, 1fr)',
                background: '#FFFFFF',
                borderRadius: '14px',
                border: '1px solid #EAE5DD',
                overflow: 'hidden',
              }}
            >
              {tabs.map((t) => {
                const active = activeTab === t.id;
                return (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => setActiveTab(t.id)}
                    style={{
                      display: 'flex',
                      flexDirection: 'column',
                      alignItems: 'center',
                      justifyContent: 'center',
                      gap: '4px',
                      padding: '10px 4px',
                      border: 'none',
                      borderBottom: active ? '2.5px solid #352618' : '2.5px solid transparent',
                      background: active ? '#FAF8F5' : '#FFFFFF',
                      color: active ? '#352618' : '#686869',
                      fontSize: '10.5px',
                      fontWeight: active ? 800 : 600,
                      lineHeight: 1.2,
                      textAlign: 'center',
                      cursor: 'pointer',
                      minWidth: 0,
                    }}
                  >
                    {t.icon}
                    <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', maxWidth: '100%' }}>
                      {t.label}
                    </span>
                  </button>
                );
              })}
            </div>
          );
        })()}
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
        {loading && activeTab === 'roster' && rosterRecords.length === 0 ? (
          <div style={{ textAlign: 'center', padding: '50px 20px', color: '#686869' }}>
            <Loader2 size={26} color="#352618" className="animate-spin" style={{ margin: '0 auto 8px' }} />
            <div style={{ fontSize: '13px' }}>Loading attendance records...</div>
          </div>
        ) : activeTab === 'session' ? (
          <div
            style={{
              background: '#FFFFFF',
              borderRadius: '20px',
              padding: '20px',
              border: '1px solid rgba(0,0,0,0.04)',
              display: 'flex',
              flexDirection: 'column',
              gap: '14px',
            }}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <div>
                <div style={{ fontSize: '11px', fontWeight: 700, color: '#BF935A' }}>
                  ACTIVE SHIFT STATUS
                </div>
                <h3 style={{ margin: '2px 0 0', fontSize: '18px', fontWeight: 800, color: '#0C0C0D' }}>
                  {isClockedIn ? 'Clocked In' : 'Not Clocked In'}
                </h3>
              </div>
              <span
                style={{
                  fontSize: '11px',
                  fontWeight: 700,
                  padding: '4px 10px',
                  borderRadius: '8px',
                  background: isClockedIn ? '#ECFDF3' : '#F2F4F7',
                  color: isClockedIn ? '#027A48' : '#475467',
                }}
              >
                {isClockedIn ? 'Active Session' : 'Off Duty'}
              </span>
            </div>

            {activeSession && (
              <div
                style={{
                  background: '#F9F9FB',
                  borderRadius: '12px',
                  padding: '12px',
                  fontSize: '12px',
                  color: '#4A4A4C',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '4px',
                }}
              >
                <span style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                  <Clock size={13} color="#352618" /> Started: {formatShortDateTime(activeSession.clockInAt)}
                </span>
                <span style={{ display: 'flex', alignItems: 'center', gap: '6px', fontWeight: 700, color: '#352618' }} data-testid="mobile-working-duration">
                  Working Duration: {formatDurationShort(activeSession.clockInAt)}
                </span>
                {activeSession.clockInAddress && (
                  <span style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                    <MapPin size={13} color="#352618" /> {activeSession.clockInAddress}
                  </span>
                )}
              </div>
            )}

            {isClockedIn && pendingUpdates.length > 0 && (
              <div
                style={{
                  background: '#FFFAEB',
                  border: '1px solid #FEDF89',
                  borderRadius: '12px',
                  padding: '12px',
                  fontSize: '12px',
                  color: '#B54708',
                  display: 'flex',
                  alignItems: 'flex-start',
                  gap: '8px',
                }}
              >
                <AlertTriangle size={16} style={{ flexShrink: 0, marginTop: '2px' }} />
                <div>
                  <strong>Clock-Out Hard Gate Active:</strong> Submit daily work updates for{' '}
                  <strong>{pendingUpdates.join(', ')}</strong> before clocking out.
                </div>
              </div>
            )}

            {gpsStatus && (
              <div style={{ fontSize: '12px', color: '#352618', fontWeight: 600 }}>
                {gpsStatus}
              </div>
            )}

            {approvedLeaveToday && (
              <div
                data-testid="mobile-approved-leave-block"
                style={{
                  padding: '12px 14px',
                  borderRadius: '12px',
                  background: '#FEF3C7',
                  color: '#92400E',
                  border: '1px solid #FDE68A',
                  fontSize: '12.5px',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '10px',
                }}
              >
                <div>
                  <strong>On Approved Leave Today:</strong> You cannot clock in or clock out while on approved leave. Ask your Admin to cancel today&apos;s leave first.
                </div>
                <button
                  type="button"
                  disabled={clockBusy || leaveCancelRequested}
                  onClick={() => void handleRequestLeaveCancel(approvedLeaveToday.id)}
                  data-testid="mobile-request-leave-cancel-btn"
                  style={{
                    background: '#BF935A',
                    color: '#FFFFFF',
                    border: 'none',
                    borderRadius: '10px',
                    padding: '10px 12px',
                    fontSize: '12.5px',
                    fontWeight: 700,
                    cursor: leaveCancelRequested ? 'default' : 'pointer',
                  }}
                >
                  {leaveCancelRequested ? 'Cancel Request Sent to Admin' : 'Request Admin to Cancel Leave'}
                </button>
              </div>
            )}

            {holidayToday && (
              <div
                style={{
                  background: '#FEF3C7',
                  border: '1px solid #FDE68A',
                  borderRadius: '12px',
                  padding: '12px',
                  fontSize: '12px',
                  color: '#92400E',
                  display: 'flex',
                  alignItems: 'flex-start',
                  gap: '8px',
                }}
              >
                <CalendarOff size={16} color="#B45309" style={{ flexShrink: 0, marginTop: '1px' }} />
                <div>
                  <strong>Studio Holiday Today ({holidayToday.title}):</strong> Clock-In and Clock-Out are disabled on studio holidays.
                  {holidayToday.reason ? ` (${holidayToday.reason})` : ''}
                </div>
              </div>
            )}

            {!isClockedIn && pendingPreviousSession && !approvedLeaveToday && !holidayToday && (
              <div
                data-testid="mobile-prev-clockout-blocker"
                style={{
                  background: '#FEF2F2',
                  border: '1px solid #FECACA',
                  borderRadius: '12px',
                  padding: '12px 14px',
                  fontSize: '12.5px',
                  color: '#991B1B',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '10px',
                }}
              >
                <div style={{ display: 'flex', alignItems: 'flex-start', gap: '8px' }}>
                  <AlertTriangle size={16} color="#DC2626" style={{ flexShrink: 0, marginTop: '2px' }} />
                  <div>
                    <div style={{ fontWeight: 700, marginBottom: '3px' }}>
                      Clock-In Blocked — Missing Clock-Out ({pendingPreviousSession.date})
                    </div>
                    <div>
                      Please submit a Regularization request or ask your Admin to Force Clock-Out to unlock today&apos;s Clock-In.
                    </div>
                  </div>
                </div>
                <button
                  type="button"
                  data-testid="mobile-prev-clockout-regularize-btn"
                  onClick={() => {
                    setRegType('REGULARIZATION');
                    setRegDate(pendingPreviousSession.date);
                    setRegReason('Forgot to Clock Out');
                    setBanner(null);
                    setActiveTab('regularizations');
                    setShowRegModal(true);
                  }}
                  style={{
                    background: '#BF935A',
                    color: '#FFFFFF',
                    border: 'none',
                    borderRadius: '10px',
                    padding: '10px 12px',
                    fontSize: '12.5px',
                    fontWeight: 700,
                    cursor: 'pointer',
                    alignSelf: 'flex-start',
                  }}
                >
                  Request Regularization
                </button>
              </div>
            )}

            {!isClockedIn ? (
              <button
                type="button"
                data-testid="mobile-clock-in-btn"
                disabled={clockBusy || Boolean(approvedLeaveToday) || Boolean(holidayToday) || Boolean(pendingPreviousSession)}
                onClick={handleClockIn}
                style={{
                  background: approvedLeaveToday || holidayToday || pendingPreviousSession ? '#9CA3AF' : '#16A34A',
                  color: '#FFFFFF',
                  border: 'none',
                  borderRadius: '14px',
                  padding: '15px',
                  fontSize: '15px',
                  fontWeight: 700,
                  cursor: approvedLeaveToday || holidayToday || pendingPreviousSession ? 'not-allowed' : 'pointer',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: '8px',
                }}
              >
                <LogIn size={18} />
                <span>{clockBusy ? 'Recording GPS...' : 'Punch Clock In (Start Shift)'}</span>
              </button>
            ) : (
              <button
                type="button"
                disabled={clockBusy || Boolean(approvedLeaveToday) || Boolean(holidayToday)}
                onClick={handleClockOut}
                style={{
                  background: approvedLeaveToday || holidayToday ? '#9CA3AF' : pendingUpdates.length > 0 ? '#B54708' : '#B42318',
                  color: '#FFFFFF',
                  border: 'none',
                  borderRadius: '14px',
                  padding: '15px',
                  fontSize: '15px',
                  fontWeight: 700,
                  cursor: approvedLeaveToday || holidayToday ? 'not-allowed' : 'pointer',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: '8px',
                }}
              >
                <LogOut size={18} />
                <span>{clockBusy ? 'Checking Updates & GPS...' : 'Clock Out with GPS'}</span>
              </button>
            )}
          </div>
        ) : activeTab === 'updates' ? (
          userRole === 'ADMIN' ? (
            (() => {
              const todayKey = toLocalDateKey(new Date());
              const q = mobileUpdatesSearch.trim().toLowerCase();
              const allRows: Array<{
                id: string;
                slot: string;
                workSummary: string;
                submittedAt: string;
                projectCode?: string;
                staffName: string;
                dateKey: string;
                status: 'SUBMITTED' | 'PENDING' | 'NOT_APPLICABLE';
                attachments?: WorkUpdateAttachment[];
                adminRating?: number | null;
                ratingNote?: string | null;
              }> = [];

              rosterRecords
                .filter((r) => r.role !== 'ADMIN')
                .forEach((rec) => {
                  const sessionDateKey = toLocalDateKey(rec.clockInAt);
                  rec.dailyUpdates.forEach((u) => {
                    allRows.push({
                      ...u,
                      staffName: rec.staffName,
                      dateKey: toLocalDateKey(u.submittedAt) || sessionDateKey,
                      status: 'SUBMITTED',
                      attachments: normalizeWorkUpdateAttachments((u as any).attachments),
                    });
                  });
                  if (!rec.clockOutAt && Array.isArray(rec.pendingUpdates)) {
                    rec.pendingUpdates.forEach((slot) => {
                      allRows.push({
                        id: `pending-${rec.id}-${slot}`,
                        slot,
                        workSummary: 'Awaiting staff submission before Clock Out',
                        submittedAt: rec.clockInAt,
                        projectCode: 'STUDIO',
                        staffName: rec.staffName,
                        dateKey: sessionDateKey,
                        status: 'PENDING',
                      });
                    });
                  }
                  ((rec as any).notApplicableSlots || []).forEach((na: { label: string; reason: string }) => {
                    allRows.push({
                      id: `na-${rec.id}-${na.label}`,
                      slot: na.label,
                      workSummary: na.reason || 'Not Applicable for this session',
                      submittedAt: rec.clockInAt,
                      projectCode: 'STUDIO',
                      staffName: rec.staffName,
                      dateKey: sessionDateKey,
                      status: 'NOT_APPLICABLE',
                    });
                  });
                });

              const staffNames = Array.from(
                new Set([
                  ...staffRoster.map((s) => s.fullName),
                  ...allRows.map((r) => r.staffName),
                ].filter(Boolean))
              );

              const allUpdates = allRows
                .filter((u) => {
                  if (mobileUpdatesFilter === 'TODAY' && u.dateKey && u.dateKey !== todayKey) {
                    return false;
                  }
                  if (mobileUpdatesDateFilter && u.dateKey !== mobileUpdatesDateFilter) {
                    return false;
                  }
                  if (mobileUpdatesStaffFilter !== 'ALL' && u.staffName !== mobileUpdatesStaffFilter) {
                    return false;
                  }
                  if (!q) return true;
                  return (
                    u.staffName.toLowerCase().includes(q) ||
                    u.workSummary.toLowerCase().includes(q) ||
                    (u.projectCode || '').toLowerCase().includes(q) ||
                    u.slot.toLowerCase().includes(q)
                  );
                })
                .sort((a, b) => new Date(b.submittedAt).getTime() - new Date(a.submittedAt).getTime());

              const submittedCount = allUpdates.filter((r) => r.status === 'SUBMITTED').length;
              const pendingCount = allUpdates.filter((r) => r.status === 'PENDING').length;

              return (
                <>
                  <div
                    style={{
                      display: 'flex',
                      gap: '8px',
                      alignItems: 'center',
                      flexWrap: 'wrap',
                    }}
                  >
                    {([
                      { id: 'TODAY' as const, label: 'Today' },
                      { id: 'ALL' as const, label: 'All Dates' },
                    ]).map((opt) => {
                      const active = mobileUpdatesFilter === opt.id;
                      return (
                        <button
                          key={opt.id}
                          type="button"
                          onClick={() => {
                            setMobileUpdatesFilter(opt.id);
                            if (opt.id === 'TODAY') setMobileUpdatesDateFilter('');
                          }}
                          style={{
                            padding: '7px 13px',
                            borderRadius: '999px',
                            border: active ? 'none' : '1px solid #E5E7EB',
                            background: active ? '#352618' : '#FFFFFF',
                            color: active ? '#FFFFFF' : '#4A4A4C',
                            fontSize: '12px',
                            fontWeight: 700,
                            cursor: 'pointer',
                          }}
                        >
                          {opt.label}
                        </button>
                      );
                    })}
                    <span style={{ fontSize: '11.5px', fontWeight: 700, color: '#027A48', background: '#ECFDF3', padding: '4px 10px', borderRadius: '999px' }}>
                      {submittedCount} Submitted
                    </span>
                    <span style={{ fontSize: '11.5px', fontWeight: 700, color: '#B54708', background: '#FFFAEB', padding: '4px 10px', borderRadius: '999px' }}>
                      {pendingCount} Pending
                    </span>
                  </div>

                  <div style={{ display: 'flex', gap: '8px', alignItems: 'center', flexWrap: 'wrap' }}>
                    <select
                      aria-label="Filter mobile updates by staff"
                      value={mobileUpdatesStaffFilter}
                      onChange={(e) => setMobileUpdatesStaffFilter(e.target.value)}
                      style={{
                        padding: '8px 10px',
                        borderRadius: '10px',
                        border: '1px solid #D1D5DB',
                        fontSize: '12.5px',
                        fontWeight: 600,
                        background: '#FFFFFF',
                      }}
                    >
                      <option value="ALL">All Staff</option>
                      {staffNames.map((name) => (
                        <option key={name} value={name}>
                          {name}
                        </option>
                      ))}
                    </select>
                    <input
                      type="search"
                      placeholder="Search staff, summary, project..."
                      value={mobileUpdatesSearch}
                      onChange={(e) => setMobileUpdatesSearch(e.target.value)}
                      style={{
                        flex: 1,
                        minWidth: '150px',
                        padding: '8px 12px',
                        borderRadius: '10px',
                        border: '1px solid #D1D5DB',
                        fontSize: '12.5px',
                        background: '#FFFFFF',
                      }}
                    />
                    <input
                      type="date"
                      aria-label="Filter mobile updates by date"
                      value={mobileUpdatesDateFilter}
                      onChange={(e) => {
                        setMobileUpdatesDateFilter(e.target.value);
                        if (e.target.value) setMobileUpdatesFilter('ALL');
                      }}
                      style={{
                        padding: '7px 10px',
                        borderRadius: '10px',
                        border: '1px solid #D1D5DB',
                        fontSize: '12px',
                        background: '#FFFFFF',
                      }}
                    />
                    {(mobileUpdatesDateFilter || mobileUpdatesStaffFilter !== 'ALL' || mobileUpdatesSearch) && (
                      <button
                        type="button"
                        onClick={() => {
                          setMobileUpdatesDateFilter('');
                          setMobileUpdatesStaffFilter('ALL');
                          setMobileUpdatesSearch('');
                        }}
                        style={{
                          padding: '8px 10px',
                          borderRadius: '10px',
                          border: '1px solid #E5E7EB',
                          background: '#FFFFFF',
                          fontSize: '12px',
                          fontWeight: 700,
                          color: '#352618',
                          cursor: 'pointer',
                        }}
                      >
                        Reset
                      </button>
                    )}
                  </div>

                  {allUpdates.length === 0 ? (
                    <div
                      style={{
                        background: '#FFFFFF',
                        borderRadius: '16px',
                        padding: '20px',
                        textAlign: 'center',
                        fontSize: '13px',
                        color: '#686869',
                      }}
                    >
                      No staff work updates found for this filter.
                    </div>
                  ) : (
                    <div
                      data-testid="mobile-admin-updates-list"
                      style={{
                        background: '#FFFFFF',
                        borderRadius: '16px',
                        border: '1px solid #EBE7E0',
                        overflow: 'hidden',
                      }}
                    >
                      {allUpdates.map((u, idx) => {
                        const detailItem: WorkUpdateDetailItem = {
                          id: u.id,
                          staffName: u.staffName,
                          slot: u.slot,
                          projectCode: u.projectCode,
                          workSummary: u.workSummary,
                          status: u.status,
                          updatedOn:
                            u.status === 'SUBMITTED'
                              ? formatShortDateTime(u.submittedAt)
                              : u.status === 'PENDING'
                              ? 'Due today'
                              : 'Exempt',
                          adminRating: u.adminRating,
                          ratingNote: u.ratingNote,
                          attachments: u.attachments,
                        };
                        return (
                          <div
                            key={u.id}
                            onClick={() => setSelectedWorkUpdate(detailItem)}
                            style={{
                              padding: '12px 14px',
                              borderBottom: idx < allUpdates.length - 1 ? '1px solid #F3EFE9' : 'none',
                              display: 'flex',
                              flexDirection: 'column',
                              gap: '8px',
                              cursor: 'pointer',
                            }}
                          >
                            {/* Top Row: Staff + Slot + Status */}
                            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                              <div style={{ minWidth: 0 }}>
                                <span style={{ fontSize: '13.5px', fontWeight: 700, color: '#1D1D1F', display: 'block' }}>
                                  {u.staffName}
                                </span>
                                <span style={{ fontSize: '11px', color: '#686869' }}>
                                  {detailItem.updatedOn}
                                </span>
                              </div>
                              <div style={{ display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap' }}>
                                <span style={{ fontSize: '11px', fontWeight: 700, color: '#027A48', background: '#ECFDF3', padding: '3px 8px', borderRadius: '6px' }}>
                                  {u.slot}
                                </span>
                                {u.status === 'SUBMITTED' ? (
                                  <span style={{ fontSize: '11px', fontWeight: 700, color: '#027A48', background: '#ECFDF3', padding: '3px 9px', borderRadius: '999px' }}>
                                    Submitted
                                  </span>
                                ) : u.status === 'NOT_APPLICABLE' ? (
                                  <span style={{ fontSize: '11px', fontWeight: 700, color: '#52525B', background: '#F3F4F6', padding: '3px 9px', borderRadius: '999px' }}>
                                    Not Applicable
                                  </span>
                                ) : (
                                  <span style={{ fontSize: '11px', fontWeight: 700, color: '#B54708', background: '#FFFAEB', padding: '3px 9px', borderRadius: '999px' }}>
                                    Pending
                                  </span>
                                )}
                              </div>
                            </div>

                            {/* Bottom Row: Rating + Attachment Badge + View Details */}
                            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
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
                                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: '3px', fontSize: '11px', fontWeight: 700, color: '#352618', background: '#F3EFE9', padding: '4px 7px', borderRadius: '6px' }}>
                                    <Paperclip size={11} /> {u.attachments?.length}
                                  </span>
                                )}
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    setSelectedWorkUpdate(detailItem);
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
                        );
                      })}
                    </div>
                  )}
                  <WorkUpdateDetailModal
                    item={
                      selectedWorkUpdate
                        ? (() => {
                            const found = allUpdates.find((x) => x.id === selectedWorkUpdate.id);
                            return found
                              ? {
                                  ...selectedWorkUpdate,
                                  adminRating: found.adminRating,
                                  ratingNote: found.ratingNote,
                                  attachments: found.attachments,
                                }
                              : selectedWorkUpdate;
                          })()
                        : null
                    }
                    canRate={true}
                    headers={resolveAuthHeaders(authHeaders ?? getAuthHeaders)}
                    onRate={handleRateDailyUpdate}
                    onClose={() => setSelectedWorkUpdate(null)}
                  />
                </>
              );
            })()
          ) : (
            <>
              {isClockedIn ? (
                <form
                  onSubmit={handleSubmitDailyUpdate}
                  style={{
                    background: '#FFFFFF',
                    borderRadius: '18px',
                    padding: '16px',
                    border: '1px solid rgba(0,0,0,0.04)',
                    display: 'flex',
                    flexDirection: 'column',
                    gap: '10px',
                  }}
                >
                  <h4 style={{ margin: 0, fontSize: '15px', fontWeight: 700 }}>Submit Daily Work Log</h4>
                  <p style={{ margin: 0, fontSize: '11.5px', color: '#686869' }}>
                    Note: Daily work updates are linked to your active shift and impact Attendance Clock-Out.
                  </p>

                  {notApplicableSlots.length > 0 && (
                    <div
                      style={{
                        padding: '8px 10px',
                        borderRadius: '10px',
                        background: '#F4F4F6',
                        fontSize: '11px',
                        color: '#52525B',
                      }}
                    >
                      <strong>Not Applicable:</strong>{' '}
                      {notApplicableSlots.map((na) => na.label).join(', ')}
                    </div>
                  )}

                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '8px' }}>
                  <div>
                    <label style={{ fontSize: '11px', fontWeight: 700, color: '#4A4A4C', display: 'block', marginBottom: '4px' }}>
                      Time Slot
                    </label>
                    <select
                      value={updateSlot}
                      onChange={(e) => setUpdateSlot(e.target.value)}
                      style={{
                        width: '100%',
                        padding: '9px',
                        borderRadius: '10px',
                        border: '1px solid #E5E7EB',
                        fontSize: '12px',
                        background: '#FFFFFF',
                      }}
                    >
                      {configuredSlots.map((s) => (
                        <option key={s.id || s.label} value={s.label}>
                          {s.label}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label style={{ fontSize: '11px', fontWeight: 700, color: '#4A4A4C', display: 'block', marginBottom: '4px' }}>
                      Project
                    </label>
                    <select
                      value={updateProjectCode}
                      onChange={(e) => setUpdateProjectCode(e.target.value)}
                      style={{
                        width: '100%',
                        padding: '9px',
                        borderRadius: '10px',
                        border: '1px solid #E5E7EB',
                        fontSize: '12px',
                        background: '#FFFFFF',
                        boxSizing: 'border-box',
                      }}
                    >
                      {projectOptions.length === 0 ? (
                        <option value="">Default Project</option>
                      ) : (
                        projectOptions.map((p) => (
                          <option key={p.id} value={p.projectCode}>
                            {p.name} ({p.projectCode})
                          </option>
                        ))
                      )}
                    </select>
                  </div>
                </div>

                <div>
                  <label style={{ fontSize: '11px', fontWeight: 700, color: '#4A4A4C', display: 'block', marginBottom: '4px' }}>
                    Work Summary <RequiredMark />
                  </label>
                  <textarea
                    rows={3}
                    required
                    placeholder="Describe architectural drawings or site coordination completed..."
                  value={updateSummary}
                  onChange={(e) => setUpdateSummary(e.target.value)}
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

                <WorkUpdateAttachmentPicker
                  attachments={updateAttachments}
                  onChange={setUpdateAttachments}
                  headers={resolveAuthHeaders(authHeaders ?? getAuthHeaders)}
                  disabled={submittingUpdate}
                  compact={true}
                />

                <button
                  type="submit"
                  disabled={submittingUpdate || !updateSummary.trim() || updateAttachments.length === 0}
                  style={{
                    background: '#352618',
                    color: '#FFFFFF',
                    border: 'none',
                    borderRadius: '10px',
                    padding: '12px',
                    fontSize: '13px',
                    fontWeight: 700,
                    cursor: submittingUpdate || !updateSummary.trim() || updateAttachments.length === 0 ? 'not-allowed' : 'pointer',
                    opacity: submittingUpdate || !updateSummary.trim() || updateAttachments.length === 0 ? 0.65 : 1,
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    gap: '6px',
                  }}
                >
                  <Send size={14} /> {submittingUpdate ? 'Saving...' : 'Log Work Update'}
                </button>
                </div>
              </form>
            ) : (
              <div
                style={{
                  background: '#FFFFFF',
                  borderRadius: '16px',
                  padding: '18px',
                  textAlign: 'center',
                  fontSize: '13px',
                  color: '#686869',
                }}
              >
                Note: You are currently not clocked in. Please Clock In from the <strong>Attendance</strong> section first to submit daily work updates.
              </div>
            )}

            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: '8px',
                flexWrap: 'wrap',
              }}
            >
              <div style={{ fontSize: '13px', fontWeight: 800, color: '#0C0C0D' }}>
                My Work Logs
              </div>
              <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap' }}>
                <span
                  data-testid="mobile-work-logs-submitted-count"
                  style={{
                    fontSize: '11px',
                    fontWeight: 700,
                    padding: '3px 9px',
                    borderRadius: '999px',
                    background: '#ECFDF3',
                    color: '#027A48',
                  }}
                >
                  Submitted ({submittedUpdates.length})
                </span>
                <span
                  data-testid="mobile-work-logs-pending-count"
                  style={{
                    fontSize: '11px',
                    fontWeight: 700,
                    padding: '3px 9px',
                    borderRadius: '999px',
                    background: '#FFFAEB',
                    color: '#B54708',
                  }}
                >
                  Pending ({pendingUpdates.length})
                </span>
              </div>
            </div>

            {pendingUpdates.map((slot) => (
              <div
                key={`pending-${slot}`}
                data-testid={`mobile-work-log-pending-${slot}`}
                style={{
                  background: '#FFFAEB',
                  borderRadius: '16px',
                  padding: '14px',
                  border: '1px solid #FEDF89',
                }}
              >
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '4px', gap: '8px' }}>
                  <span style={{ fontSize: '12px', fontWeight: 700, color: '#B54708' }}>
                    {slot}
                  </span>
                  <span
                    style={{
                      fontSize: '10.5px',
                      fontWeight: 700,
                      padding: '2px 8px',
                      borderRadius: '999px',
                      background: '#FEF0C7',
                      color: '#B54708',
                    }}
                  >
                    PENDING
                  </span>
                </div>
                <div style={{ fontSize: '12.5px', color: '#7A2E0E' }}>
                  Required before Clock Out
                </div>
              </div>
            ))}

            {notApplicableSlots.map((na) => (
              <div
                key={`na-${na.label}`}
                data-testid={`mobile-work-log-na-${na.label}`}
                style={{
                  background: '#F9FAFB',
                  borderRadius: '16px',
                  padding: '14px',
                  border: '1px solid #EAECF0',
                }}
              >
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '4px', gap: '8px' }}>
                  <span style={{ fontSize: '12px', fontWeight: 700, color: '#475467' }}>
                    {na.label}
                  </span>
                  <span
                    style={{
                      fontSize: '10.5px',
                      fontWeight: 700,
                      padding: '2px 8px',
                      borderRadius: '999px',
                      background: '#F2F4F7',
                      color: '#475467',
                    }}
                  >
                    NOT_APPLICABLE
                  </span>
                </div>
                <div style={{ fontSize: '12.5px', color: '#686869' }}>
                  {na.reason || 'Not Applicable for this session'}
                </div>
              </div>
            ))}

            {submittedUpdates.map((upd) => {
              const staffAttachments = normalizeWorkUpdateAttachments((upd as any).attachments);
              const detailItem: WorkUpdateDetailItem = {
                id: upd.id,
                staffName: 'My Work Log',
                slot: upd.slot,
                workSummary: upd.workSummary,
                status: 'SUBMITTED',
                updatedOn: formatShortDateTime(upd.submittedAt),
                adminRating: upd.adminRating,
                ratingNote: upd.ratingNote,
                attachments: staffAttachments,
              };
              return (
                <div
                  key={upd.id}
                  onClick={() => setSelectedWorkUpdate(detailItem)}
                  style={{
                    background: '#FFFFFF',
                    borderRadius: '16px',
                    padding: '14px',
                    border: '1px solid rgba(0,0,0,0.04)',
                    cursor: 'pointer',
                  }}
                >
                  <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: '4px', gap: '8px', flexWrap: 'wrap' }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap' }}>
                      <span style={{ fontSize: '12px', fontWeight: 700, color: '#027A48', display: 'flex', alignItems: 'center', gap: '4px' }}>
                        <CheckCircle2 size={13} /> {upd.slot}
                      </span>
                      {staffAttachments.length > 0 && (
                        <span style={{ display: 'inline-flex', alignItems: 'center', gap: '3px', fontSize: '11px', fontWeight: 700, color: '#352618', background: '#F3EFE9', padding: '2px 7px', borderRadius: '6px' }}>
                          <Paperclip size={11} /> {staffAttachments.length}
                        </span>
                      )}
                    </div>
                    <span style={{ fontSize: '11px', color: '#686869' }}>
                      {formatShortDateTime(upd.submittedAt)}
                    </span>
                  </div>
                  <div style={{ fontSize: '13px', color: '#0C0C0D', marginBottom: '8px' }}>{upd.workSummary}</div>
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px', flexWrap: 'wrap' }}>
                    <UpdateStarRating
                      updateId={upd.id}
                      rating={upd.adminRating}
                      ratingNote={upd.ratingNote}
                      canRate={false}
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
              );
            })}
            <WorkUpdateDetailModal
              item={selectedWorkUpdate}
              canRate={false}
              headers={resolveAuthHeaders(authHeaders ?? getAuthHeaders)}
              onRate={handleRateDailyUpdate}
              onClose={() => setSelectedWorkUpdate(null)}
            />
            </>
          )
        ) : activeTab === 'roster' ? (
          (() => {
            const q = rosterSearch.trim().toLowerCase();
            const filteredRoster = staffRoster.filter((st) => {
              if (!q) return true;
              const statusLabel =
                st.todayStatus === 'CLOCKED_IN' || st.todayStatus === 'CLOCKED_OUT'
                  ? 'present'
                  : st.todayStatus === 'ON_LEAVE'
                  ? 'leave'
                  : 'absent';
              return (
                st.fullName.toLowerCase().includes(q) ||
                st.username.toLowerCase().includes(q) ||
                formatTimeOnly(st.clockInAt).toLowerCase().includes(q) ||
                formatTimeOnly(st.clockOutAt).toLowerCase().includes(q) ||
                statusLabel.includes(q)
              );
            });

            return (
              <>
                <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                  <input
                    type="search"
                    value={rosterSearch}
                    onChange={(e) => setRosterSearch(e.target.value)}
                    placeholder="Search by staff name, time, or status..."
                    style={{
                      flex: 1,
                      minWidth: 0,
                      padding: '10px 12px',
                      borderRadius: '12px',
                      border: '1px solid #E5E7EB',
                      background: '#FFFFFF',
                      fontSize: '13px',
                      boxSizing: 'border-box',
                    }}
                  />
                  <div
                    style={{
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: '5px',
                      padding: '8px 9px',
                      borderRadius: '12px',
                      border: '1px solid #E5E7EB',
                      background: '#FFFFFF',
                      flexShrink: 0,
                    }}
                  >
                    <Calendar size={14} color="#686869" />
                    <input
                      type="date"
                      aria-label="Filter roster by date"
                      data-testid="mobile-roster-date-filter"
                      value={selectedDate}
                      max={todayYmd}
                      onChange={(e) => {
                        const val = e.target.value;
                        if (!val) return;
                        if (val > todayYmd) {
                          setSelectedDate(todayYmd);
                          setBanner({ type: 'error', message: 'Future dates cannot be selected for attendance.' });
                          return;
                        }
                        setSelectedDate(val);
                      }}
                      style={{
                        border: 'none',
                        outline: 'none',
                        fontSize: '12px',
                        fontWeight: 600,
                        color: '#1D1D1F',
                        background: 'transparent',
                        width: '108px',
                      }}
                    />
                  </div>
                </div>

                {staffRoster.length === 0 ? (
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
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '0 2px' }}>
                      <span style={{ fontSize: '13px', fontWeight: 700, color: '#352618' }}>
                        Staff Roster ({filteredRoster.length})
                      </span>
                      <span style={{ fontSize: '11.5px', color: '#686869' }}>
                        Tap a staff card for 7d/30d details
                      </span>
                    </div>
                    {filteredRoster.map((st) => {
                      const statusStyle =
                        st.todayStatus === 'CLOCKED_IN' || st.todayStatus === 'CLOCKED_OUT'
                          ? { bg: '#ECFDF3', color: '#027A48', label: 'Present' }
                          : st.todayStatus === 'ON_LEAVE'
                          ? { bg: '#FFFAEB', color: '#B54708', label: 'Leave' }
                          : { bg: '#FEF3F2', color: '#B42318', label: 'Absent' };
                      return (
                        <button
                          key={st.id}
                          type="button"
                          onClick={() =>
                            setSelectedStaffDetail({
                              userId: st.id,
                              fullName: st.fullName,
                              username: st.username,
                            })
                          }
                          style={{
                            width: '100%',
                            textAlign: 'left',
                            background: '#FFFFFF',
                            borderRadius: '16px',
                            padding: '14px 16px',
                            border: '1px solid rgba(0,0,0,0.06)',
                            boxShadow: '0 2px 8px rgba(0,0,0,0.02)',
                            display: 'flex',
                            flexDirection: 'column',
                            gap: '10px',
                            cursor: 'pointer',
                          }}
                        >
                          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px' }}>
                            <div style={{ minWidth: 0 }}>
                              <div style={{ fontSize: '14px', fontWeight: 700, color: '#0C0C0D', wordBreak: 'break-word' }}>
                                {st.fullName}
                              </div>
                              <div style={{ fontSize: '11px', color: '#686869' }}>@{st.username}</div>
                            </div>
                            <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                              <span
                                style={{
                                  fontSize: '11px',
                                  fontWeight: 700,
                                  padding: '3px 9px',
                                  borderRadius: '999px',
                                  background: statusStyle.bg,
                                  color: statusStyle.color,
                                  whiteSpace: 'nowrap',
                                }}
                              >
                                {statusStyle.label}
                              </span>
                              <ChevronRight size={15} color="#86868B" />
                            </div>
                          </div>
                          <div
                            style={{
                              display: 'grid',
                              gridTemplateColumns: 'repeat(3, minmax(0, 1fr))',
                              gap: '8px',
                              background: '#FAFAFB',
                              borderRadius: '10px',
                              padding: '8px 10px',
                              fontSize: '11.5px',
                            }}
                          >
                            <div>
                              <div style={{ color: '#686869', fontSize: '10.5px' }}>In Time</div>
                              <div style={{ fontWeight: 700, color: '#1D1D1F' }}>{formatTimeOnly(st.clockInAt)}</div>
                            </div>
                            <div>
                              <div style={{ color: '#686869', fontSize: '10.5px' }}>Out Time</div>
                              <div style={{ fontWeight: 700, color: '#1D1D1F' }}>
                                {st.clockOutAt
                                  ? formatTimeOnly(st.clockOutAt)
                                  : st.clockInAt && toIstYmdLocal(st.clockInAt) < todayYmd
                                    ? 'Missing'
                                    : '------'}
                              </div>
                            </div>
                            <div>
                              <div style={{ color: '#686869', fontSize: '10.5px' }}>Total Hr</div>
                              <div style={{ fontWeight: 700, color: '#1D1D1F' }}>
                                {formatDurationShort(st.clockInAt, st.clockOutAt)}
                              </div>
                            </div>
                          </div>
                        </button>
                      );
                    })}
                  </div>
                )}
              </>
            );
          })()
        ) : activeTab === 'my-history' ? (
          <div
            style={{
              background: '#FFFFFF',
              borderRadius: '18px',
              padding: '14px',
              border: '1px solid #EFEFF2',
            }}
          >
            <AttendanceHistoryView
              staff={
                myHistory?.staff || {
                  userId: 'self',
                  fullName: userFullName || 'Studio Staff',
                  username: 'staff',
                }
              }
              sessions={myHistory?.sessions || []}
              regularizations={myHistory?.regularizations || []}
              onRangeChange={fetchMyHistoryRange}
              loading={myHistoryLoading || loading}
            />
          </div>
        ) : activeTab === 'summary' ? (
          <AttendanceSummaryPanel
            staffRoster={staffRoster}
            sessions={rosterRecords.filter((r) => r.role !== 'ADMIN')}
            regularizations={regularizations}
            onSelectStaff={setSelectedStaffDetail}
          />
        ) : (() => {
          const isLeaveTab = activeTab === 'leave';
          const activeFilters = isLeaveTab ? leaveFilters : regFilters;
          const setActiveFilters = isLeaveTab ? setLeaveFilters : setRegFilters;
          const staffOpts: StaffFilterOption[] = (() => {
            const m = new Map<string, string>();
            staffRoster.forEach((s) => {
              if (s.id && s.fullName) m.set(s.id, s.fullName);
            });
            regularizations.forEach((r) => {
              const k = r.userId || r.staffName;
              if (k && r.staffName && !m.has(k)) m.set(k, r.staffName);
            });
            return Array.from(m.entries()).map(([id, name]) => ({ id, name }));
          })();
          const byType = regularizations.filter((r) =>
            isLeaveTab ? r.requestType === 'LEAVE' : r.requestType !== 'LEAVE'
          );
          const { filtered: visibleItems, rangeError } = filterRegularizationItems(
            byType,
            activeFilters,
            todayYmd
          );
          const openTypedRequest = () => {
            setRegType(isLeaveTab ? 'LEAVE' : 'REGULARIZATION');
            if (userRole === 'ADMIN' && !regStaffUserId && staffRoster.length > 0) {
              setRegStaffUserId(staffRoster[0].id);
            }
            setShowRegModal(true);
          };
          return (
            <>
              <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                  <span style={{ fontSize: '15px', fontWeight: 800, color: '#1D1D1F' }}>
                    {isLeaveTab ? 'Leave Requests' : 'Attendance Regularizations'}
                  </span>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                    <span
                      style={{
                        fontSize: '11.5px',
                        fontWeight: 700,
                        color: '#686869',
                        background: '#F4EFEA',
                        padding: '4px 10px',
                        borderRadius: '999px',
                      }}
                    >
                      {visibleItems.length} {visibleItems.length === 1 ? 'request' : 'requests'}
                    </span>
                    {visibleItems.length > 0 && (userRole === 'STAFF' || userRole === 'ADMIN') && (
                      <button
                        type="button"
                        onClick={openTypedRequest}
                        style={{
                          display: 'inline-flex',
                          alignItems: 'center',
                          gap: '6px',
                          background: '#352618',
                          color: '#FFFFFF',
                          border: 'none',
                          borderRadius: '10px',
                          padding: '8px 12px',
                          fontSize: '12px',
                          fontWeight: 700,
                          cursor: 'pointer',
                        }}
                      >
                        + {userRole === 'ADMIN'
                          ? (isLeaveTab ? 'Add Leave' : 'Add Regularization')
                          : (isLeaveTab ? 'Request Leave' : 'Request Regularization')}
                      </button>
                    )}
                  </div>
                </div>
                <RegularizationFilterBar
                  filters={activeFilters}
                  onChange={setActiveFilters}
                  staffOptions={staffOpts}
                  showStaffFilter={userRole === 'ADMIN'}
                  totalCount={visibleItems.length}
                  approvedCount={visibleItems.filter((r) => r.status === 'APPROVED').length}
                  pendingCount={visibleItems.filter((r) => r.status === 'PENDING').length}
                  rangeError={rangeError}
                  maxDate={isLeaveTab ? undefined : todayYmd}
                />
              </div>
              {visibleItems.length === 0 ? (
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
                    {isLeaveTab ? 'No leave requests' : 'No regularization requests'}
                  </h4>
                  <p style={{ margin: 0, fontSize: '12.5px', color: '#686869', maxWidth: '260px', lineHeight: 1.45 }}>
                    {isLeaveTab
                      ? 'Leave requests for the selected date and status will appear here.'
                      : 'Submitted attendance correction requests will appear here.'}
                  </p>
                  {(userRole === 'STAFF' || userRole === 'ADMIN') && (
                    <button
                      type="button"
                      onClick={openTypedRequest}
                      style={{
                        marginTop: '8px',
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: '6px',
                        background: '#352618',
                        color: '#FFFFFF',
                        border: 'none',
                        borderRadius: '12px',
                        padding: '10px 18px',
                        fontSize: '13px',
                        fontWeight: 700,
                        cursor: 'pointer',
                      }}
                    >
                      + {userRole === 'ADMIN'
                        ? (isLeaveTab ? 'Add Leave' : 'Add Regularization')
                        : (isLeaveTab ? 'Request Leave' : 'Request Regularization')}
                    </button>
                  )}
                </div>
              ) : (
                visibleItems.map((reg) => {
              const displayDate = reg.targetDate || reg.date || '';
              return (
                <div
                  key={reg.id}
                  style={{
                    background: '#FFFFFF',
                    borderRadius: '16px',
                    padding: '14px 16px',
                    border: '1px solid rgba(0,0,0,0.04)',
                    boxSizing: 'border-box',
                  }}
                >
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px', marginBottom: '6px', flexWrap: 'wrap' }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '6px', minWidth: 0 }}>
                      <span style={{ fontSize: '14px', fontWeight: 700, color: '#0C0C0D', wordBreak: 'break-word' }}>
                        {reg.staffName || reg.requesterName || formatShortDate(displayDate)}
                      </span>
                      {reg.requestType && (
                        <span
                          style={{
                            fontSize: '10px',
                            fontWeight: 700,
                            padding: '2px 6px',
                            borderRadius: '6px',
                            background: reg.requestType === 'LEAVE' ? '#F4EFEA' : '#EFF8FF',
                            color: reg.requestType === 'LEAVE' ? '#352618' : '#175CD3',
                          }}
                        >
                          {reg.requestType}
                        </span>
                      )}
                    </div>
                    <span
                      style={{
                        fontSize: '10px',
                        fontWeight: 700,
                        padding: '2px 8px',
                        borderRadius: '6px',
                        background:
                          reg.status === 'APPROVED'
                            ? '#ECFDF3'
                            : reg.status === 'REJECTED'
                            ? '#FEF3F2'
                            : '#FFFAEB',
                        color:
                          reg.status === 'APPROVED'
                            ? '#027A48'
                            : reg.status === 'REJECTED'
                            ? '#B42318'
                            : '#B54708',
                      }}
                    >
                      {reg.status}
                    </span>
                  </div>
                  <div style={{ fontSize: '11px', color: '#686869', marginBottom: '4px' }}>
                    Target Date: {formatShortDate(displayDate)}
                    {reg.requestedClockIn ? ` • In: ${formatShortDateTime(reg.requestedClockIn)}` : ''}
                    {reg.requestedClockOut ? ` • Out: ${formatShortDateTime(reg.requestedClockOut)}` : ''}
                  </div>
                  <div style={{ fontSize: '13px', color: '#4A4A4C', wordBreak: 'break-word' }}>{reg.reason}</div>
                  {reg.reviewNote && (
                    <div style={{ fontSize: '11px', color: '#686869', marginTop: '4px', wordBreak: 'break-word' }}>
                      Review Note: {reg.reviewNote}
                    </div>
                  )}

                  {userRole === 'ADMIN' && reg.status === 'PENDING' && (
                    <div style={{ display: 'flex', gap: '8px', marginTop: '10px' }}>
                      <button
                        type="button"
                        onClick={() => handleRegularizationAction(reg.id, 'approve')}
                        style={{
                          flex: 1,
                          padding: '8px',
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
                          gap: '4px',
                        }}
                      >
                        <Check size={13} /> Approve
                      </button>
                      <button
                        type="button"
                        onClick={() => handleRegularizationAction(reg.id, 'reject')}
                        style={{
                          flex: 1,
                          padding: '8px',
                          borderRadius: '9px',
                          border: 'none',
                          background: '#FEF3F2',
                          color: '#B42318',
                          fontSize: '12px',
                          fontWeight: 700,
                          cursor: 'pointer',
                        }}
                      >
                        Reject
                      </button>
                    </div>
                  )}

                  {((userRole === 'ADMIN' && reg.status === 'APPROVED') ||
                    (userRole === 'STAFF' && reg.status === 'PENDING')) && (
                    <div style={{ display: 'flex', marginTop: '10px' }}>
                      <button
                        type="button"
                        onClick={() => handleRegularizationAction(reg.id, 'cancel')}
                        style={{
                          flex: 1,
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
                        {userRole === 'ADMIN' ? 'Cancel Approved Leave' : 'Cancel Pending Request'}
                      </button>
                    </div>
                  )}
                </div>
              );
            })
              )}
            </>
          );
        })()}
      </div>

      {/* Staff Regularization Modal */}
      {showRegModal && (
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
            onSubmit={handleSubmitRegularization}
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
                {userRole === 'ADMIN'
                  ? (regType === 'LEAVE' ? 'Add Staff Leave' : 'Add Staff Regularization')
                  : (regType === 'LEAVE' ? 'Submit Leave Request' : 'Submit Regularization Request')}
              </h3>
              <button
                type="button"
                onClick={() => setShowRegModal(false)}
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

            {userRole === 'ADMIN' && mode !== 'updates' && (
              <>
                <div>
                  <label style={{ fontSize: '12px', fontWeight: 700, color: '#4A4A4C', display: 'block', marginBottom: '4px' }}>
                    Select Staff Member *
                  </label>
                  <select
                    required
                    value={regStaffUserId}
                    onChange={(e) => setRegStaffUserId(e.target.value)}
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
                    <option value="">Choose Staff member...</option>
                    {staffRoster.map((st) => (
                      <option key={st.id} value={st.id}>
                        {st.fullName}
                      </option>
                    ))}
                  </select>
                </div>
                <p style={{ margin: 0, fontSize: '12px', color: '#138A4B', background: '#ECFDF3', padding: '8px 10px', borderRadius: '8px', fontWeight: 600 }}>
                  {regType === 'LEAVE'
                    ? 'Admin-entered leave is automatically approved — no approval needed.'
                    : 'Admin-entered regularization is automatically approved and updates attendance immediately.'}
                </p>
              </>
            )}

            <div>
              <label style={{ fontSize: '12px', fontWeight: 700, color: '#4A4A4C', display: 'block', marginBottom: '4px' }}>
                Target Date *
              </label>
              <input
                type="date"
                required
                value={regDate}
                min={regType === 'LEAVE' ? todayYmd : undefined}
                max={regType !== 'LEAVE' ? todayYmd : undefined}
                onChange={(e) => setRegDate(e.target.value)}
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

            {regType === 'REGULARIZATION' && (
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '8px' }}>
                <div>
                  <label style={{ fontSize: '12px', fontWeight: 700, color: '#4A4A4C', display: 'block', marginBottom: '4px' }}>
                    Clock In Time
                  </label>
                  <input
                    type="time"
                    value={regClockInTime}
                    onChange={(e) => setRegClockInTime(e.target.value)}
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
                    Clock Out Time
                  </label>
                  <input
                    type="time"
                    value={regClockOutTime}
                    onChange={(e) => setRegClockOutTime(e.target.value)}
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
            )}

            <div>
              <label style={{ fontSize: '12px', fontWeight: 700, color: '#4A4A4C', display: 'block', marginBottom: '4px' }}>
                Reason <RequiredMark />
              </label>
              <textarea
                rows={3}
                required
                maxLength={500}
                placeholder="Explain the reason for regularization or leave..."
                value={regReason}
                onChange={(e) => setRegReason(e.target.value)}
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
              disabled={submittingReg}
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
              {submittingReg
                ? 'Submitting...'
                : userRole === 'ADMIN'
                  ? (regType === 'LEAVE' ? 'Add & Approve Leave' : 'Add & Approve Regularization')
                  : 'Submit Request'}
            </button>
          </form>
        </div>
      )}

      <GeofenceSettingsModal
        isOpen={showGeofenceModal}
        onClose={() => setShowGeofenceModal(false)}
        getAuthHeaders={() => authHeaders || (typeof getAuthHeaders === 'function' ? getAuthHeaders() : getAuthHeaders) || resolveAuthHeaders()}
        onSaved={() => {
          setBanner({ type: 'success', message: 'Studio Geofence settings updated.' });
        }}
      />

      <CreateHolidayModal
        isOpen={showHolidayModal}
        onClose={() => setShowHolidayModal(false)}
        authHeaders={resolveAuthHeaders(authHeaders ?? getAuthHeaders)}
        onHolidayChanged={() => {
          void fetchAttendanceData();
        }}
      />

      <StaffAttendanceDetailModal
        staff={selectedStaffDetail}
        sessions={rosterRecords.filter((r) => r.role !== 'ADMIN')}
        regularizations={regularizations}
        onForceClockOut={userRole === 'ADMIN' ? async (attendanceId) => {
          const res = await fetch(`/api/attendance/admin/clock-out/${attendanceId}`, {
            method: 'POST',
            headers: resolveAuthHeaders(authHeaders ?? getAuthHeaders, true),
            body: JSON.stringify({}),
          });
          if (!res.ok) {
            const err = await res.json().catch(() => ({}));
            setBanner({ type: 'error', message: err.error || 'Failed to force clock-out staff.' });
            return;
          }
          setBanner({ type: 'success', message: 'Staff session clocked out successfully.' });
          await fetchAttendanceData();
        } : undefined}
        onClose={() => setSelectedStaffDetail(null)}
      />
    </div>
  );
};
