import React, { useEffect, useMemo, useState } from 'react';
import { Calendar, Clock, Info } from 'lucide-react';

export interface StaffSummaryTarget {
  userId: string;
  fullName: string;
  username: string;
  accountCreatedAt?: string | null;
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
    adminRating?: number | null;
    ratingNote?: string | null;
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

export type AttendanceRangeMode = '7d' | '30d' | 'custom';

interface AttendanceHistoryViewProps {
  staff: StaffSummaryTarget;
  sessions: StaffSessionItem[];
  regularizations: StaffLeaveItem[];
  onRangeChange?: (from: string, to: string) => void;
  loading?: boolean;
}

function toDayKey(isoOrDate: string | Date): string {
  const d = new Date(isoOrDate);
  if (Number.isNaN(d.getTime())) return '';
  return d.toISOString().slice(0, 10);
}

function addDaysToKey(dayKey: string, delta: number): string {
  const d = new Date(`${dayKey}T00:00:00.000Z`);
  d.setUTCDate(d.getUTCDate() + delta);
  return d.toISOString().slice(0, 10);
}

function toIstYmd(input: string | Date): string {
  const d = typeof input === 'string' ? new Date(input) : input;
  if (Number.isNaN(d.getTime())) return '';
  return new Date(d.getTime() + 330 * 60000).toISOString().slice(0, 10);
}

function formatShortTime(iso: string | null, isMissingPastDay = false): string {
  if (!iso) return isMissingPastDay ? 'Missing' : '------';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', hour12: false });
}

function formatHours(startIso: string, endIso: string | null): string {
  const start = new Date(startIso).getTime();
  if (Number.isNaN(start)) return '—';
  if (!endIso && toIstYmd(startIso) < toIstYmd(new Date())) {
    return '— (Missing Clock-Out)';
  }
  const end = endIso ? new Date(endIso).getTime() : Date.now();
  const mins = Math.max(0, Math.round((end - start) / 60000));
  return `${Math.floor(mins / 60)}h ${mins % 60}m${endIso ? '' : ' (Live)'}`;
}

export function AttendanceHistoryView({
  staff,
  sessions,
  regularizations,
  onRangeChange,
  loading = false,
}: AttendanceHistoryViewProps) {
  const todayKey = useMemo(() => toDayKey(new Date()), []);
  const accountCreatedKey = useMemo(
    () => (staff.accountCreatedAt ? toDayKey(staff.accountCreatedAt) : ''),
    [staff.accountCreatedAt]
  );

  const [rangeMode, setRangeMode] = useState<AttendanceRangeMode>('7d');
  const [customFrom, setCustomFrom] = useState<string>(() => {
    const d = addDaysToKey(toDayKey(new Date()), -29);
    return accountCreatedKey && d < accountCreatedKey ? accountCreatedKey : d;
  });
  const [customTo, setCustomTo] = useState<string>(() => toDayKey(new Date()));

  const effectiveBounds = useMemo(() => {
    let rawStart = todayKey;
    let rawEnd = todayKey;

    if (rangeMode === '7d') {
      rawStart = addDaysToKey(todayKey, -6);
    } else if (rangeMode === '30d') {
      rawStart = addDaysToKey(todayKey, -29);
    } else {
      rawStart = customFrom || addDaysToKey(todayKey, -29);
      rawEnd = customTo || todayKey;
    }

    if (rawEnd > todayKey) rawEnd = todayKey;
    if (accountCreatedKey && rawStart < accountCreatedKey) {
      rawStart = accountCreatedKey;
    }
    if (accountCreatedKey && rawEnd < accountCreatedKey) {
      rawEnd = accountCreatedKey;
    }
    if (rawStart > rawEnd) {
      rawStart = rawEnd;
    }

    return { startKey: rawStart, endKey: rawEnd };
  }, [rangeMode, customFrom, customTo, todayKey, accountCreatedKey]);

  useEffect(() => {
    if (onRangeChange) {
      onRangeChange(effectiveBounds.startKey, effectiveBounds.endKey);
    }
  }, [effectiveBounds.startKey, effectiveBounds.endKey, onRangeChange]);

  const report = useMemo(() => {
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
      const matchesStaff =
        (r.userId && r.userId === staff.userId) || r.staffName === staff.fullName;
      if (matchesStaff && r.requestType === 'LEAVE' && r.status === 'APPROVED' && r.targetDate) {
        const key = toDayKey(r.targetDate);
        if (key) leaveDays.add(key);
      }
    }

    const days: Array<{
      key: string;
      label: string;
      shortDate: string;
      status: 'PRESENT' | 'LEAVE' | 'ABSENT' | 'WEEK_OFF';
      hours: number;
    }> = [];

    let presentCount = 0;
    let leaveCount = 0;
    let absentCount = 0;
    let weekOffCount = 0;
    let totalMinutes = 0;
    const rangeSessions: StaffSessionItem[] = [];

    let cursor = effectiveBounds.startKey;
    let guard = 0;
    while (cursor <= effectiveBounds.endKey && guard < 400) {
      guard += 1;
      const d = new Date(`${cursor}T00:00:00.000Z`);
      const dayOfWeek = d.getUTCDay();
      const daySessions = sessionByDay.get(cursor) || [];
      let status: 'PRESENT' | 'LEAVE' | 'ABSENT' | 'WEEK_OFF' = 'ABSENT';
      let dayMins = 0;

      if (daySessions.length > 0) {
        status = 'PRESENT';
        presentCount += 1;
        for (const s of daySessions) {
          rangeSessions.push(s);
          const start = new Date(s.clockInAt).getTime();
          const isTodaySession = toIstYmd(s.clockInAt) === toIstYmd(new Date());
          if (!s.clockOutAt && !isTodaySession) {
            continue; // Past-day missing clock-out counts as 0h until regularized
          }
          const end = s.clockOutAt ? new Date(s.clockOutAt).getTime() : Date.now();
          if (!Number.isNaN(start) && !Number.isNaN(end)) {
            dayMins += Math.max(0, Math.round((end - start) / 60000));
          }
        }
        totalMinutes += dayMins;
      } else if (leaveDays.has(cursor)) {
        status = 'LEAVE';
        leaveCount += 1;
      } else if (dayOfWeek === 0) {
        status = 'WEEK_OFF';
        weekOffCount += 1;
      } else {
        status = 'ABSENT';
        absentCount += 1;
      }

      days.push({
        key: cursor,
        label: d.toLocaleDateString('en-US', { weekday: 'short', timeZone: 'UTC' }),
        shortDate: d.toLocaleDateString('en-GB', { day: '2-digit', month: 'short', timeZone: 'UTC' }),
        status,
        hours: Math.round((dayMins / 60) * 10) / 10,
      });

      cursor = addDaysToKey(cursor, 1);
    }

    const workingDays = presentCount + leaveCount + absentCount;
    const attendancePct = workingDays > 0 ? Math.round((presentCount / workingDays) * 100) : 100;

    return {
      days,
      presentCount,
      leaveCount,
      absentCount,
      weekOffCount,
      totalHoursText: `${Math.floor(totalMinutes / 60)}h ${totalMinutes % 60}m`,
      attendancePct,
      rangeSessions: rangeSessions.sort(
        (a, b) => new Date(b.clockInAt).getTime() - new Date(a.clockInAt).getTime()
      ),
    };
  }, [staff, sessions, regularizations, effectiveBounds]);

  const isCompactGrid = report.days.length <= 7;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
      {/* Range Switch */}
      <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap', alignItems: 'center' }}>
        {([
          { id: '7d' as const, label: 'Last 7 Days' },
          { id: '30d' as const, label: '1 Month' },
          { id: 'custom' as const, label: 'Custom Date' },
        ]).map((opt) => {
          const active = rangeMode === opt.id;
          return (
            <button
              key={opt.id}
              type="button"
              onClick={() => setRangeMode(opt.id)}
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

      {/* Custom Date Range Picker */}
      {rangeMode === 'custom' && (
        <div
          style={{
            display: 'flex',
            gap: '10px',
            flexWrap: 'wrap',
            alignItems: 'center',
            background: '#F9F8F6',
            padding: '10px 12px',
            borderRadius: '12px',
            border: '1px solid #EAE6E1',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
            <label style={{ fontSize: '12px', fontWeight: 700, color: '#4A4A4C' }}>From</label>
            <input
              type="date"
              value={effectiveBounds.startKey}
              min={accountCreatedKey || undefined}
              max={effectiveBounds.endKey}
              onChange={(e) => {
                const val = e.target.value;
                if (!val) return;
                setCustomFrom(accountCreatedKey && val < accountCreatedKey ? accountCreatedKey : val);
              }}
              style={{
                padding: '6px 10px',
                borderRadius: '8px',
                border: '1px solid #D1D5DB',
                fontSize: '12.5px',
                fontWeight: 600,
                color: '#1D1D1F',
                background: '#FFFFFF',
              }}
            />
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
            <label style={{ fontSize: '12px', fontWeight: 700, color: '#4A4A4C' }}>To</label>
            <input
              type="date"
              value={effectiveBounds.endKey}
              min={accountCreatedKey || undefined}
              max={todayKey}
              onChange={(e) => {
                const val = e.target.value;
                if (!val) return;
                setCustomTo(val > todayKey ? todayKey : val);
              }}
              style={{
                padding: '6px 10px',
                borderRadius: '8px',
                border: '1px solid #D1D5DB',
                fontSize: '12.5px',
                fontWeight: 600,
                color: '#1D1D1F',
                background: '#FFFFFF',
              }}
            />
          </div>
        </div>
      )}

      {accountCreatedKey && (
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: '6px',
            fontSize: '11.5px',
            color: '#686869',
            background: '#F8F6F3',
            padding: '7px 10px',
            borderRadius: '8px',
          }}
        >
          <Info size={13} color="#8B5E3C" />
          <span>
            Showing records from{' '}
            <strong>
              {new Date(`${effectiveBounds.startKey}T00:00:00.000Z`).toLocaleDateString('en-GB', {
                day: '2-digit',
                month: 'short',
                year: 'numeric',
                timeZone: 'UTC',
              })}
            </strong>{' '}
            to{' '}
            <strong>
              {new Date(`${effectiveBounds.endKey}T00:00:00.000Z`).toLocaleDateString('en-GB', {
                day: '2-digit',
                month: 'short',
                year: 'numeric',
                timeZone: 'UTC',
              })}
            </strong>{' '}
            (Account created:{' '}
            {new Date(`${accountCreatedKey}T00:00:00.000Z`).toLocaleDateString('en-GB', {
              day: '2-digit',
              month: 'short',
              year: 'numeric',
              timeZone: 'UTC',
            })}
            )
          </span>
        </div>
      )}

      {/* KPI Cards */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(105px, 1fr))', gap: '10px' }}>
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
        <div style={{ background: '#F3F4F6', borderRadius: '12px', padding: '10px 12px' }}>
          <div style={{ fontSize: '11px', fontWeight: 600, color: '#4B5563' }}>Week Off</div>
          <div style={{ fontSize: '20px', fontWeight: 800, color: '#4B5563' }}>{report.weekOffCount}d</div>
        </div>
        <div style={{ background: '#F9F4EF', borderRadius: '12px', padding: '10px 12px' }}>
          <div style={{ fontSize: '11px', fontWeight: 600, color: '#352618' }}>Total Hours</div>
          <div style={{ fontSize: '18px', fontWeight: 800, color: '#352618' }}>{report.totalHoursText}</div>
        </div>
      </div>

      {/* Red / Green / Amber / Grey Daily Chart */}
      <div style={{ background: '#FAFAFB', borderRadius: '14px', padding: '14px', border: '1px solid #EFEFF2' }}>
        <div
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            marginBottom: '10px',
            flexWrap: 'wrap',
            gap: '8px',
          }}
        >
          <span style={{ fontSize: '13px', fontWeight: 700, color: '#1D1D1F' }}>
            Daily Attendance ({report.attendancePct}% Present{loading ? ' • Loading...' : ''})
          </span>
          <div style={{ display: 'flex', gap: '10px', flexWrap: 'wrap', fontSize: '11.5px', color: '#686869' }}>
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: '4px' }}>
              <span style={{ width: '9px', height: '9px', borderRadius: '2px', background: '#248A3D' }} /> Present
            </span>
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: '4px' }}>
              <span style={{ width: '9px', height: '9px', borderRadius: '2px', background: '#DF3344' }} /> Absent
            </span>
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: '4px' }}>
              <span style={{ width: '9px', height: '9px', borderRadius: '2px', background: '#D97706' }} /> Leave
            </span>
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: '4px' }}>
              <span style={{ width: '9px', height: '9px', borderRadius: '2px', background: '#9CA3AF' }} /> Week Off (Sun)
            </span>
          </div>
        </div>

        <div
          style={{
            display: 'grid',
            gridTemplateColumns: isCompactGrid
              ? `repeat(${Math.max(1, report.days.length)}, minmax(0, 1fr))`
              : 'repeat(auto-fill, minmax(46px, 1fr))',
            gap: '6px',
          }}
        >
          {report.days.map((day) => {
            const bg =
              day.status === 'PRESENT'
                ? '#248A3D'
                : day.status === 'LEAVE'
                ? '#D97706'
                : day.status === 'WEEK_OFF'
                ? '#9CA3AF'
                : '#DF3344';
            const badgeText =
              day.status === 'WEEK_OFF'
                ? 'WO'
                : isCompactGrid && day.hours > 0
                ? `${day.hours}h`
                : day.status[0];

            return (
              <div
                key={day.key}
                title={`${day.shortDate} (${day.label}): ${day.status === 'WEEK_OFF' ? 'Week Off (Sunday)' : day.status}${day.hours > 0 ? ` — ${day.hours}h` : ''}`}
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
                    height: isCompactGrid ? '42px' : '28px',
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
                  {badgeText}
                </div>
                <span style={{ fontSize: '9.5px', color: '#686869', whiteSpace: 'nowrap' }}>
                  {isCompactGrid ? `${day.label} ${day.shortDate}` : day.shortDate}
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
          <div
            style={{
              padding: '20px',
              textAlign: 'center',
              background: '#F9FAFB',
              borderRadius: '12px',
              fontSize: '12.5px',
              color: '#686869',
            }}
          >
            No clock-in sessions recorded in the selected date range.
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
                <div
                  style={{
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                    fontSize: '12.5px',
                    fontWeight: 700,
                    color: '#1D1D1F',
                    flexWrap: 'wrap',
                    gap: '6px',
                  }}
                >
                  <span>
                    {new Date(sess.clockInAt).toLocaleDateString('en-GB', {
                      day: '2-digit',
                      month: 'short',
                      year: 'numeric',
                    })}
                  </span>
                  <span style={{ color: '#352618', display: 'inline-flex', alignItems: 'center', gap: '4px' }}>
                    <Clock size={12} /> {formatShortTime(sess.clockInAt)} –{' '}
                    {formatShortTime(sess.clockOutAt ?? null, !sess.clockOutAt && toIstYmd(sess.clockInAt) < toIstYmd(new Date()))} ({formatHours(sess.clockInAt, sess.clockOutAt ?? null)})
                  </span>
                </div>
                {sess.dailyUpdates.length > 0 && (
                  <div style={{ marginTop: '6px', display: 'flex', flexDirection: 'column', gap: '4px' }}>
                    {sess.dailyUpdates.map((u) => (
                      <div
                        key={u.id}
                        style={{
                          fontSize: '11.5px',
                          color: '#4A4A4C',
                          background: '#F9F9FB',
                          padding: '5px 8px',
                          borderRadius: '6px',
                        }}
                      >
                        <strong>{u.slot}</strong>
                        {u.projectCode ? ` (${u.projectCode})` : ''}: {u.workSummary}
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
  );
}
