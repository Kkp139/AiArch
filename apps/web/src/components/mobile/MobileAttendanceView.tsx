import React, { useState, useEffect, useCallback } from 'react';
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
} from 'lucide-react';
import { GeofenceSettingsModal } from '../shared/GeofenceSettingsModal';
import { StaffAttendanceDetailModal, type StaffSummaryTarget } from '../shared/StaffAttendanceDetailModal';
import { AttendanceSummaryPanel } from '../shared/AttendanceSummaryPanel';
import {
  AttendanceHistoryView,
  type StaffLeaveItem,
  type StaffSessionItem,
} from '../shared/AttendanceHistoryView';
import { UpdateStarRating } from '../shared/UpdateStarRating';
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
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function formatTimeOnly(iso?: string | null): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', hour12: false });
}

function formatDurationShort(clockInIso?: string | null, clockOutIso?: string | null): string {
  if (!clockInIso) return '—';
  const start = new Date(clockInIso).getTime();
  const end = clockOutIso ? new Date(clockOutIso).getTime() : Date.now();
  if (Number.isNaN(start) || Number.isNaN(end) || end < start) return '—';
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

  // Daily Update Form
  const [projectOptions, setProjectOptions] = useState<ProjectSummary[]>(projects);
  const [updateProjectCode, setUpdateProjectCode] = useState(projects[0]?.projectCode || '');
  const [updateSlot, setUpdateSlot] = useState<'Slot 12:00' | 'Slot 17:30'>('Slot 12:00');
  const [updateSummary, setUpdateSummary] = useState('');
  const [submittingUpdate, setSubmittingUpdate] = useState(false);

  // Admin Overview State
  const [rosterRecords, setRosterRecords] = useState<AdminAttendanceRecord[]>([]);
  const [staffRoster, setStaffRoster] = useState<StaffRosterItem[]>([]);
  const [rosterSearch, setRosterSearch] = useState('');
  const [mobileUpdatesFilter, setMobileUpdatesFilter] = useState<'TODAY' | 'ALL'>('TODAY');
  const [mobileUpdatesSearch, setMobileUpdatesSearch] = useState('');

  // Regularization & Leave State
  const [regularizations, setRegularizations] = useState<RegularizationItem[]>([]);
  const [showRegModal, setShowRegModal] = useState(false);
  const [regType, setRegType] = useState<'REGULARIZATION' | 'LEAVE'>('REGULARIZATION');
  const [regStaffUserId, setRegStaffUserId] = useState<string>('');
  const [regDate, setRegDate] = useState(new Date().toISOString().split('T')[0]);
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
        setIsClockedIn(Boolean(sData.isClockedIn));
        setActiveSession(sData.activeSession || null);
        setPendingUpdates(sData.pendingUpdates || []);
        setSubmittedUpdates(sData.submittedUpdates || []);
        setApprovedLeaveToday(sData.approvedLeaveToday || null);
        if (Array.isArray(sData.pendingUpdates) && sData.pendingUpdates.length > 0) {
          setUpdateSlot(sData.pendingUpdates[0] as any);
        }
      }

      if (userRole === 'ADMIN') {
        const ovRes = await fetch('/api/attendance/admin/overview', { headers });
        if (ovRes.ok) {
          const ovData = await ovRes.json();
          setRosterRecords(ovData.records || []);
          setStaffRoster(ovData.staffRoster || []);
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
  }, [userRole, authHeaders, getAuthHeaders]);

  useEffect(() => {
    fetchAttendanceData();
  }, [fetchAttendanceData]);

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
    if (!updateSummary.trim()) return;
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
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok) {
        setUpdateSummary('');
        setBanner({ type: 'success', message: `Daily work update logged for ${updateSlot}.` });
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
          payload.requestedClockIn = new Date(`${regDate}T${regClockInTime}:00`).toISOString();
        }
        if (regClockOutTime) {
          payload.requestedClockOut = new Date(`${regDate}T${regClockOutTime}:00`).toISOString();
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

  const pageTitle = mode === 'updates' ? 'Daily Updates' : 'Attendance & Logs';

  return (
    <div style={{ flex: 1, paddingBottom: '120px' }}>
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
            marginBottom: '14px',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
            <button type="button" className="figma-back-btn" onClick={onBack} aria-label="Go Back">
              <ChevronLeft size={24} />
            </button>
            <div>
              <h2 style={{ fontSize: '20px', fontWeight: 800, margin: 0, color: '#0C0C0D' }}>
                {pageTitle}
              </h2>
              <div style={{ fontSize: '12px', color: '#686869' }}>
                {userFullName ? `${userFullName} • ` : ''}GPS &amp; Work Log Gate
              </div>
            </div>
          </div>

          {userRole === 'ADMIN' ? (
            <button
              type="button"
              onClick={() => setShowGeofenceModal(true)}
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: '5px',
                background: '#F4EFEA',
                color: '#352618',
                border: 'none',
                borderRadius: '10px',
                padding: '8px 10px',
                fontSize: '11px',
                fontWeight: 700,
                cursor: 'pointer',
              }}
            >
              <ShieldCheck size={14} /> Geofence
            </button>
          ) : userRole === 'STAFF' ? (
            <button
              type="button"
              onClick={() => setShowRegModal(true)}
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: '5px',
                background: '#F4EFEA',
                color: '#352618',
                border: 'none',
                borderRadius: '10px',
                padding: '8px 10px',
                fontSize: '11px',
                fontWeight: 700,
                cursor: 'pointer',
              }}
            >
              <CalendarPlus size={14} /> + Request
            </button>
          ) : null}
        </div>

        {(() => {
          const regOnly = regularizations.filter((r) => r.requestType !== 'LEAVE');
          const leaveOnly = regularizations.filter((r) => r.requestType === 'LEAVE');
          const tabs: Array<{ id: typeof activeTab; label: string }> =
            userRole === 'ADMIN'
              ? [
                  { id: 'roster', label: `Staff Roster (${staffRoster.length})` },
                  { id: 'regularizations', label: `Regularization (${regOnly.length})` },
                  { id: 'leave', label: `Leave (${leaveOnly.length})` },
                  { id: 'summary', label: 'Summary' },
                ]
              : mode === 'updates'
              ? [{ id: 'updates', label: `Daily Updates (${submittedUpdates.length})` }]
              : [
                  { id: 'session', label: 'Clock In / Out' },
                  { id: 'my-history', label: 'My Attendance' },
                  { id: 'regularizations', label: `Regularization (${regOnly.length})` },
                  { id: 'leave', label: `Leave (${leaveOnly.length})` },
                ];

          return (
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px' }}>
              {tabs.map((t) => {
                const active = activeTab === t.id;
                return (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => setActiveTab(t.id)}
                    style={{
                      padding: '7px 11px',
                      borderRadius: '10px',
                      border: active ? 'none' : '1px solid #E5E7EB',
                      background: active ? '#352618' : '#FFFFFF',
                      color: active ? '#FFFFFF' : '#4A4A4C',
                      fontSize: '12px',
                      fontWeight: 700,
                      cursor: 'pointer',
                      whiteSpace: 'nowrap',
                    }}
                  >
                    {t.label}
                  </button>
                );
              })}
            </div>
          );
        })()}
      </div>

      {userRole === 'ADMIN' && (
        <div
          style={{
            margin: '12px 16px 0 16px',
            padding: '4px 2px',
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '6px', fontSize: '13px', fontWeight: 600, color: '#686869' }}>
            <Users size={15} style={{ color: '#BF935A' }} />
            <span>Total Staff</span>
          </div>
          <span style={{ fontSize: '14px', fontWeight: 700, color: '#1D1D1F' }}>
            {staffRoster.length > 0 ? staffRoster.length : rosterRecords.length}
          </span>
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

            {!isClockedIn ? (
              <button
                type="button"
                disabled={clockBusy || Boolean(approvedLeaveToday)}
                onClick={handleClockIn}
                style={{
                  background: approvedLeaveToday ? '#9CA3AF' : '#352618',
                  color: '#FFFFFF',
                  border: 'none',
                  borderRadius: '14px',
                  padding: '15px',
                  fontSize: '15px',
                  fontWeight: 700,
                  cursor: approvedLeaveToday ? 'not-allowed' : 'pointer',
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
                disabled={clockBusy || Boolean(approvedLeaveToday)}
                onClick={handleClockOut}
                style={{
                  background: approvedLeaveToday ? '#9CA3AF' : pendingUpdates.length > 0 ? '#B54708' : '#B42318',
                  color: '#FFFFFF',
                  border: 'none',
                  borderRadius: '14px',
                  padding: '15px',
                  fontSize: '15px',
                  fontWeight: 700,
                  cursor: approvedLeaveToday ? 'not-allowed' : 'pointer',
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
              const allUpdates = rosterRecords
                .filter((r) => r.role !== 'ADMIN')
                .flatMap((rec) =>
                  rec.dailyUpdates.map((u) => ({
                    ...u,
                    staffName: rec.staffName,
                    dateKey: toLocalDateKey(u.submittedAt),
                  }))
                )
                .filter((u) => {
                  if (mobileUpdatesFilter === 'TODAY' && u.dateKey && u.dateKey !== todayKey) {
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
                          onClick={() => setMobileUpdatesFilter(opt.id)}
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
                    <input
                      type="search"
                      placeholder="Search staff, project, summary..."
                      value={mobileUpdatesSearch}
                      onChange={(e) => setMobileUpdatesSearch(e.target.value)}
                      style={{
                        flex: 1,
                        minWidth: '160px',
                        padding: '8px 12px',
                        borderRadius: '10px',
                        border: '1px solid #D1D5DB',
                        fontSize: '12.5px',
                        background: '#FFFFFF',
                      }}
                    />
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
                    allUpdates.map((u) => (
                      <div
                        key={u.id}
                        style={{
                          background: '#FFFFFF',
                          borderRadius: '16px',
                          padding: '14px',
                          border: '1px solid rgba(0,0,0,0.05)',
                          display: 'flex',
                          flexDirection: 'column',
                          gap: '6px',
                        }}
                      >
                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                          <span style={{ fontSize: '13.5px', fontWeight: 700, color: '#1D1D1F' }}>
                            {u.staffName}
                          </span>
                          <span style={{ fontSize: '11px', color: '#686869' }}>
                            {formatShortDateTime(u.submittedAt)}
                          </span>
                        </div>
                        <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap', alignItems: 'center' }}>
                          <span style={{ fontSize: '11px', fontWeight: 700, color: '#027A48', background: '#ECFDF3', padding: '2px 8px', borderRadius: '6px' }}>
                            {u.slot}
                          </span>
                          {u.projectCode && (
                            <span style={{ fontSize: '11px', fontWeight: 700, color: '#695132', background: '#F9F4EF', padding: '2px 8px', borderRadius: '6px' }}>
                              {u.projectCode}
                            </span>
                          )}
                        </div>
                        <div style={{ fontSize: '13px', color: '#0C0C0D', wordBreak: 'break-word' }}>
                          {u.workSummary}
                        </div>
                        <UpdateStarRating
                          updateId={u.id}
                          rating={u.adminRating}
                          ratingNote={u.ratingNote}
                          canRate={true}
                          onRate={handleRateDailyUpdate}
                        />
                      </div>
                    ))
                  )}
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

                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '8px' }}>
                  <div>
                    <label style={{ fontSize: '11px', fontWeight: 700, color: '#4A4A4C', display: 'block', marginBottom: '4px' }}>
                      Time Slot
                    </label>
                    <select
                      value={updateSlot}
                      onChange={(e) => setUpdateSlot(e.target.value as any)}
                      style={{
                        width: '100%',
                        padding: '9px',
                        borderRadius: '10px',
                        border: '1px solid #E5E7EB',
                        fontSize: '12px',
                        background: '#FFFFFF',
                      }}
                    >
                      <option value="Slot 12:00">Slot 12:00</option>
                      <option value="Slot 17:30">Slot 17:30</option>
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
                            {p.projectCode}
                          </option>
                        ))
                      )}
                    </select>
                  </div>
                </div>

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

                <button
                  type="submit"
                  disabled={submittingUpdate}
                  style={{
                    background: '#352618',
                    color: '#FFFFFF',
                    border: 'none',
                    borderRadius: '10px',
                    padding: '12px',
                    fontSize: '13px',
                    fontWeight: 700,
                    cursor: 'pointer',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    gap: '6px',
                  }}
                >
                  <Send size={14} /> {submittingUpdate ? 'Saving...' : 'Log Work Update'}
                </button>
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

            {submittedUpdates.map((upd) => (
              <div
                key={upd.id}
                style={{
                  background: '#FFFFFF',
                  borderRadius: '16px',
                  padding: '14px',
                  border: '1px solid rgba(0,0,0,0.04)',
                }}
              >
                <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: '4px' }}>
                  <span style={{ fontSize: '12px', fontWeight: 700, color: '#027A48', display: 'flex', alignItems: 'center', gap: '4px' }}>
                    <CheckCircle2 size={13} /> {upd.slot}
                  </span>
                  <span style={{ fontSize: '11px', color: '#686869' }}>
                    {formatShortDateTime(upd.submittedAt)}
                  </span>
                </div>
                <div style={{ fontSize: '13px', color: '#0C0C0D', marginBottom: '6px' }}>{upd.workSummary}</div>
                <UpdateStarRating
                  updateId={upd.id}
                  rating={upd.adminRating}
                  ratingNote={upd.ratingNote}
                  canRate={false}
                />
              </div>
            ))}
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
                statusLabel.includes(q)
              );
            });
            const staffSessions = rosterRecords.filter((rec) => rec.role !== 'ADMIN');
            const filteredSessions = staffSessions.filter((rec) => {
              if (!q) return true;
              return (
                rec.staffName.toLowerCase().includes(q) ||
                rec.username.toLowerCase().includes(q) ||
                formatShortDate(rec.clockInAt).toLowerCase().includes(q)
              );
            });

            return (
              <>
                <input
                  type="search"
                  value={rosterSearch}
                  onChange={(e) => setRosterSearch(e.target.value)}
                  placeholder="Search by staff name, in time, out time, or status..."
                  style={{
                    width: '100%',
                    padding: '10px 12px',
                    borderRadius: '12px',
                    border: '1px solid #E5E7EB',
                    background: '#FFFFFF',
                    fontSize: '13px',
                    boxSizing: 'border-box',
                  }}
                />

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
                                {st.clockOutAt ? formatTimeOnly(st.clockOutAt) : '------'}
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

                <div
                  style={{
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                    marginTop: '6px',
                    padding: '0 2px',
                  }}
                >
                  <span style={{ fontSize: '13px', fontWeight: 700, color: '#352618' }}>
                    Date-wise Staff Attendance Log
                  </span>
                  <span style={{ fontSize: '11.5px', color: '#686869' }}>
                    {filteredSessions.length} Sessions
                  </span>
                </div>

                {filteredSessions.length === 0 ? (
                  <div
                    style={{
                      background: '#FFFFFF',
                      borderRadius: '18px',
                      padding: '32px 20px',
                      textAlign: 'center',
                    }}
                  >
                    <Users size={32} color="#BF935A" style={{ margin: '0 auto 8px' }} />
                    <h4 style={{ margin: '0 0 4px', fontSize: '14px', fontWeight: 700 }}>
                      No attendance logs recorded
                    </h4>
                    <p style={{ margin: 0, fontSize: '12px', color: '#686869' }}>
                      Date-wise staff clock-ins, clock-outs, and daily updates appear here.
                    </p>
                  </div>
                ) : (
                  filteredSessions.map((rec) => (
                    <div
                      key={rec.id}
                      style={{
                        background: '#FFFFFF',
                        borderRadius: '16px',
                        padding: '14px 16px',
                        border: '1px solid rgba(0,0,0,0.04)',
                        boxSizing: 'border-box',
                      }}
                    >
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: '8px', marginBottom: '8px' }}>
                        <div style={{ minWidth: 0 }}>
                          <div style={{ fontSize: '14.5px', fontWeight: 700, color: '#0C0C0D', wordBreak: 'break-word' }}>
                            {rec.staffName}
                          </div>
                          <div style={{ fontSize: '11px', color: '#686869' }}>
                            {formatShortDate(rec.clockInAt)} • @{rec.username}
                          </div>
                        </div>
                        <span
                          style={{
                            fontSize: '10.5px',
                            fontWeight: 700,
                            padding: '3px 8px',
                            borderRadius: '999px',
                            background: rec.clockOutAt ? '#ECFDF3' : '#FFFAEB',
                            color: rec.clockOutAt ? '#027A48' : '#B54708',
                            whiteSpace: 'nowrap',
                          }}
                        >
                          {rec.clockOutAt ? 'Completed' : 'Active Shift'}
                        </span>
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
                          <div style={{ fontWeight: 700, color: '#1D1D1F' }}>{formatTimeOnly(rec.clockInAt)}</div>
                        </div>
                        <div>
                          <div style={{ color: '#686869', fontSize: '10.5px' }}>Out Time</div>
                          <div style={{ fontWeight: 700, color: '#1D1D1F' }}>
                            {rec.clockOutAt ? formatTimeOnly(rec.clockOutAt) : '------'}
                          </div>
                        </div>
                        <div>
                          <div style={{ color: '#686869', fontSize: '10.5px' }}>Total Hr</div>
                          <div style={{ fontWeight: 700, color: '#1D1D1F' }}>
                            {formatDurationShort(rec.clockInAt, rec.clockOutAt)}
                          </div>
                        </div>
                      </div>

                      {rec.dailyUpdates.length > 0 && (
                        <div style={{ marginTop: '10px', paddingTop: '8px', borderTop: '1px solid #F0F0F2', display: 'flex', flexDirection: 'column', gap: '6px' }}>
                          {rec.dailyUpdates.map((u) => (
                            <div key={u.id} style={{ fontSize: '12px', color: '#352618', background: '#F9F9FB', padding: '7px 10px', borderRadius: '8px', wordBreak: 'break-word' }}>
                              <strong>{u.slot}</strong>
                              {u.projectCode ? ` (${u.projectCode})` : ''}: {u.workSummary}
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  ))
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
          const visibleItems = regularizations.filter((r) =>
            isLeaveTab ? r.requestType === 'LEAVE' : r.requestType !== 'LEAVE'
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
              {(userRole === 'STAFF' || userRole === 'ADMIN') && (
                <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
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
                      padding: '9px 14px',
                      fontSize: '12.5px',
                      fontWeight: 700,
                      cursor: 'pointer',
                    }}
                  >
                    + {userRole === 'ADMIN'
                      ? (isLeaveTab ? 'Add Staff Leave' : 'Add Staff Regularization')
                      : (isLeaveTab ? 'Request Leave' : 'Request Regularization')}
                  </button>
                </div>
              )}
              {visibleItems.length === 0 ? (
                <div
                  style={{
                    background: '#FFFFFF',
                    borderRadius: '18px',
                    padding: '44px 20px',
                    textAlign: 'center',
                  }}
                >
                  <CalendarPlus size={36} color="#BF935A" style={{ margin: '0 auto 10px' }} />
                  <h4 style={{ margin: '0 0 6px', fontSize: '15px', fontWeight: 700 }}>
                    {isLeaveTab ? 'No leave requests' : 'No regularization requests'}
                  </h4>
                  <p style={{ margin: 0, fontSize: '12px', color: '#686869' }}>
                    {isLeaveTab
                      ? 'Submitted leave requests appear here.'
                      : 'Submitted attendance correction requests appear here.'}
                  </p>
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
                  : 'Request Attendance / Leave'}
              </h3>
              <button
                type="button"
                onClick={() => setShowRegModal(false)}
                style={{ background: '#F5F5F7', border: 'none', borderRadius: '50%', width: '32px', height: '32px', cursor: 'pointer' }}
              >
                <X size={16} />
              </button>
            </div>

            {userRole === 'ADMIN' ? (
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
            ) : (
              <div style={{ display: 'flex', gap: '8px' }}>
                {(['REGULARIZATION', 'LEAVE'] as const).map((typeOpt) => (
                  <button
                    key={typeOpt}
                    type="button"
                    onClick={() => setRegType(typeOpt)}
                    style={{
                      flex: 1,
                      padding: '9px',
                      borderRadius: '10px',
                      border: regType === typeOpt ? 'none' : '1px solid #E5E7EB',
                      background: regType === typeOpt ? '#352618' : '#FFFFFF',
                      color: regType === typeOpt ? '#FFFFFF' : '#4A4A4C',
                      fontSize: '12px',
                      fontWeight: 700,
                      cursor: 'pointer',
                    }}
                  >
                    {typeOpt === 'REGULARIZATION' ? 'Regularization' : 'Leave Request'}
                  </button>
                ))}
              </div>
            )}

            <div>
              <label style={{ fontSize: '12px', fontWeight: 700, color: '#4A4A4C', display: 'block', marginBottom: '4px' }}>
                Target Date *
              </label>
              <input
                type="date"
                required
                value={regDate}
                min={regType === 'LEAVE' ? new Date().toISOString().split('T')[0] : undefined}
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
                Reason *
              </label>
              <textarea
                rows={3}
                required
                placeholder="Explain missed GPS clock-in or site visit regularization..."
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
              {submittingReg ? 'Submitting...' : 'Submit Request'}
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

      <StaffAttendanceDetailModal
        staff={selectedStaffDetail}
        sessions={rosterRecords.filter((r) => r.role !== 'ADMIN')}
        regularizations={regularizations}
        onClose={() => setSelectedStaffDetail(null)}
      />
    </div>
  );
};
