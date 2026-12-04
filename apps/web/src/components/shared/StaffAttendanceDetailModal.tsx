import React, { useMemo, useState } from 'react';
import { Calendar, Clock, X } from 'lucide-react';

export interface StaffSummaryTarget {
  userId: string;
  fullName: string;
  username: string;
}

export interface StaffSessionItem {
  id: string;
  userId?: string;
  staffName: string;
  username: string;
  clockInAt: string;
  clockOutAt?: string | null;
  isRegularized?: boolean;
  dailyUpdates: Array<{
    id: string;
    slot: string;
    workSummary: string;
    projectCode?: string;
  }>;
}

export interface StaffLeaveItem {
  id: string;
  userId?: string;
  staffName?: string;
  requestType?: string;
  status: string;
  targetDate?: string;
}

interface StaffAttendanceDetailModalProps {
  staff: StaffSummaryTarget | null;
  sessions: StaffSessionItem[];
  regularizations: StaffLeaveItem[];
  onClose: () => void;
}

function toDayKey(isoOrDate: string | Date): string {
  const d = new Date(isoOrDate);
  if (Number.isNaN(d.getTime())) return '';
  return d.toISOString().slice(0, 10);
}

function formatShortTime(iso: string | null): string {
  if (!iso) return '------';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', hour12: false });
}

function formatHours(startIso: string, endIso: string | null): string {
  const start = new Date(startIso).getTime();
  if (Number.isNaN(start)) return '—';
  const end = endIso ? new Date(endIso).getTime() : Date.now();
  const mins = Math.max(0, Math.round((end - start) / 60000));
  return `${Math.floor(mins / 60)}h ${mins % 60}m`;
}

export function StaffAttendanceDetailModal({
  staff,
  sessions,
  regularizations,
  onClose,
}: StaffAttendanceDetailModalProps) {
  const [rangeDays, setRangeDays] = useState<7 | 30>(7);

  const report = useMemo(() => {
    if (!staff) return null;

    const staffSessions = sessions.filter(
      (s) => (s.userId && s.userId === staff.userId) || s.staffName === staff.fullName
    );
    const sessionByDay = new Map<string, StaffSessionItem[]>();
    for (const s of staffSessions) {
      const key = toDayKey(s.clockInAt);
      if (!key) continue;
      const list = sessionByDay.get(key) || [];
      list.push(s);
      sessionByDay.set(key, list);
    }

    const leaveDays = new Set<string>();
    for (const r of regularizations) {
      const matchesStaff = (r.userId && r.userId === staff.userId) || r.staffName === staff.fullName;
      if (matchesStaff && r.requestType === 'LEAVE' && r.status === 'APPROVED' && r.targetDate) {
        const key = toDayKey(r.targetDate);
        if (key) leaveDays.add(key);
      }
    }

    const today = new Date();
    const days: Array<{
      key: string;
      label: string;
      shortDate: string;
      status: 'PRESENT' | 'LEAVE' | 'ABSENT';
      hours: number;
    }> = [];

    let presentCount = 0;
    let leaveCount = 0;
    let absentCount = 0;
    let totalMinutes = 0;
    const rangeSessions: StaffSessionItem[] = [];

    for (let i = rangeDays - 1; i >= 0; i -= 1) {
      const d = new Date(today);
      d.setDate(today.getDate() - i);
      const key = toDayKey(d);
      const daySessions = sessionByDay.get(key) || [];
      let status: 'PRESENT' | 'LEAVE' | 'ABSENT' = 'ABSENT';
      let dayMins = 0;

      if (daySessions.length > 0) {
        status = 'PRESENT';
        presentCount += 1;
        for (const sess of daySessions) {
          rangeSessions.push(sess);
          const sTime = new Date(sess.clockInAt).getTime();
          const eTime = sess.clockOutAt ? new Date(sess.clockOutAt).getTime() : Date.now();
          if (!Number.isNaN(sTime) && !Number.isNaN(eTime)) {
            dayMins += Math.max(0, Math.round((eTime - sTime) / 60000));
          }
        }
        totalMinutes += dayMins;
      } else if (leaveDays.has(key)) {
        status = 'LEAVE';
        leaveCount += 1;
      } else {
        absentCount += 1;
      }

      days.push({
        key,
        label: d.toLocaleDateString('en-US', { weekday: 'short' }),
        shortDate: `${d.getDate()}/${d.getMonth() + 1}`,
        status,
        hours: Math.round((dayMins / 60) * 10) / 10,
      });
    }

    const attendancePct = Math.round((presentCount / rangeDays) * 100);
    return {
      days,
      presentCount,
      leaveCount,
      absentCount,
      totalHoursText: `${Math.floor(totalMinutes / 60)}h ${totalMinutes % 60}m`,
      attendancePct,
      rangeSessions: rangeSessions.sort(
        (a, b) => new Date(b.clockInAt).getTime() - new Date(a.clockInAt).getTime()
      ),
    };
  }, [staff, sessions, regularizations, rangeDays]);

  if (!staff || !report) return null;

  return (
    <div
      style={{
        position: 'fixed',
        inset: 0,
        zIndex: 1100,
        background: 'rgba(12, 12, 13, 0.52)',
        backdropFilter: 'blur(4px)',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        padding: '16px',
      }}
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        style={{
          width: '100%',
          maxWidth: '640px',
          maxHeight: '90vh',
          overflowY: 'auto',
          background: '#FFFFFF',
          borderRadius: '20px',
          padding: '20px',
          boxShadow: '0 24px 60px rgba(0,0,0,0.22)',
          display: 'flex',
          flexDirection: 'column',
          gap: '16px',
        }}
      >
        {/* Header */}
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: '12px' }}>
          <div>
            <h3 style={{ margin: 0, fontSize: '17px', fontWeight: 700, color: '#1D1D1F' }}>
              {staff.fullName}
            </h3>
            <p style={{ margin: '2px 0 0', fontSize: '12px', color: '#686869' }}>
              @{staff.username} • Attendance &amp; Work History
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            style={{ background: '#F4F4F6', border: 'none', borderRadius: '50%', width: '32px', height: '32px', cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center' }}
          >
            <X size={16} />
          </button>
        </div>

        {/* Range Switch */}
        <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
          {([
            { days: 7 as const, label: 'Last 7 Days' },
            { days: 30 as const, label: 'Last 1 Month (30 Days)' },
          ]).map((opt) => {
            const active = rangeDays === opt.days;
            return (
              <button
                key={opt.days}
                type="button"
                onClick={() => setRangeDays(opt.days)}
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '6px',
                  padding: '7px 14px',
                  borderRadius: '999px',
                  border: active ? 'none' : '1px solid #E5E7EB',
                  background: active ? '#352618' : '#FFFFFF',
                  color: active ? '#FFFFFF' : '#1D1D1F',
                  fontSize: '12.5px',
                  fontWeight: 700,
                  cursor: 'pointer',
                }}
              >
                <Calendar size={13} />
                {opt.label}
              </button>
            );
          })}
        </div>

        {/* KPI Cards */}
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(110px, 1fr))', gap: '10px' }}>
          <div style={{ background: '#ECFDF3', borderRadius: '12px', padding: '10px 12px' }}>
            <div style={{ fontSize: '11px', fontWeight: 600, color: '#027A48' }}>Present</div>
            <div style={{ fontSize: '20px', fontWeight: 800, color: '#027A48' }}>{report.presentCount}d</div>
          </div>
          <div style={{ background: '#FEF3F2', borderRadius: '12px', padding: '10px 12px' }}>
            <div style={{ fontSize: '11px', fontWeight: 600, color: '#B42318' }}>Absent</div>
            <div style={{ fontSize: '20px', fontWeight: 800, color: '#B42318' }}>{report.absentCount}d</div>
          </div>
          <div style={{ background: '#FFFAEB', borderRadius: '12px', padding: '10px 12px' }}>
            <div style={{ fontSize: '11px', fontWeight: 600, color: '#B54708' }}>Leave</div>
            <div style={{ fontSize: '20px', fontWeight: 800, color: '#B54708' }}>{report.leaveCount}d</div>
          </div>
          <div style={{ background: '#F9F4EF', borderRadius: '12px', padding: '10px 12px' }}>
            <div style={{ fontSize: '11px', fontWeight: 600, color: '#352618' }}>Total Hours</div>
            <div style={{ fontSize: '18px', fontWeight: 800, color: '#352618' }}>{report.totalHoursText}</div>
          </div>
        </div>

        {/* Red / Green Daily Chart */}
        <div style={{ background: '#FAFAFB', borderRadius: '14px', padding: '14px', border: '1px solid #EFEFF2' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '10px', flexWrap: 'wrap', gap: '8px' }}>
            <span style={{ fontSize: '13px', fontWeight: 700, color: '#1D1D1F' }}>
              Daily Attendance Chart ({report.attendancePct}% Present)
            </span>
            <div style={{ display: 'flex', gap: '12px', fontSize: '11.5px', color: '#686869' }}>
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: '4px' }}>
                <span style={{ width: '9px', height: '9px', borderRadius: '2px', background: '#248A3D' }} /> Present
              </span>
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: '4px' }}>
                <span style={{ width: '9px', height: '9px', borderRadius: '2px', background: '#DF3344' }} /> Absent
              </span>
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: '4px' }}>
                <span style={{ width: '9px', height: '9px', borderRadius: '2px', background: '#D97706' }} /> Leave
              </span>
            </div>
          </div>

          <div
            style={{
              display: 'grid',
              gridTemplateColumns: rangeDays === 7 ? 'repeat(7, minmax(0, 1fr))' : 'repeat(10, minmax(0, 1fr))',
              gap: '6px',
            }}
          >
            {report.days.map((day) => {
              const bg =
                day.status === 'PRESENT' ? '#248A3D' : day.status === 'LEAVE' ? '#D97706' : '#DF3344';
              return (
                <div
                  key={day.key}
                  title={`${day.shortDate} (${day.label}): ${day.status}${day.hours > 0 ? ` — ${day.hours}h` : ''}`}
                  style={{
                    display: 'flex',
                    flexDirection: 'column',
                    alignItems: 'center',
                    gap: '4px',
                  }}
                >
                  <div
                    style={{
                      width: '100%',
                      height: rangeDays === 7 ? '44px' : '26px',
                      borderRadius: '6px',
                      background: bg,
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      color: '#FFFFFF',
                      fontSize: '10.5px',
                      fontWeight: 700,
                    }}
                  >
                    {rangeDays === 7 ? (day.hours > 0 ? `${day.hours}h` : day.status[0]) : day.status[0]}
                  </div>
                  <span style={{ fontSize: '10px', color: '#686869', whiteSpace: 'nowrap' }}>
                    {rangeDays === 7 ? `${day.label} ${day.shortDate}` : day.shortDate}
                  </span>
                </div>
              );
            })}
          </div>
        </div>

        {/* Sessions List */}
        <div>
          <div style={{ fontSize: '13px', fontWeight: 700, color: '#352618', marginBottom: '8px' }}>
            Sessions in Selected Period ({report.rangeSessions.length})
          </div>
          {report.rangeSessions.length === 0 ? (
            <div style={{ padding: '20px', textAlign: 'center', background: '#F9FAFB', borderRadius: '12px', fontSize: '12.5px', color: '#686869' }}>
              No clock-in sessions recorded in the last {rangeDays} days.
            </div>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
              {report.rangeSessions.map((sess) => (
                <div
                  key={sess.id}
                  style={{
                    padding: '10px 12px',
                    borderRadius: '12px',
                    border: '1px solid #EFEFF2',
                    background: '#FFFFFF',
                  }}
                >
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: '12.5px', fontWeight: 700, color: '#1D1D1F' }}>
                    <span>{new Date(sess.clockInAt).toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' })}</span>
                    <span style={{ color: '#352618', display: 'inline-flex', alignItems: 'center', gap: '4px' }}>
                      <Clock size={12} /> {formatShortTime(sess.clockInAt)} – {formatShortTime(sess.clockOutAt ?? null)} ({formatHours(sess.clockInAt, sess.clockOutAt ?? null)})
                    </span>
                  </div>
                  {sess.dailyUpdates.length > 0 && (
                    <div style={{ marginTop: '6px', display: 'flex', flexDirection: 'column', gap: '4px' }}>
                      {sess.dailyUpdates.map((u) => (
                        <div key={u.id} style={{ fontSize: '11.5px', color: '#4A4A4C', background: '#F9F9FB', padding: '5px 8px', borderRadius: '6px' }}>
                          <strong>{u.slot}</strong>{u.projectCode ? ` (${u.projectCode})` : ''}: {u.workSummary}
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
