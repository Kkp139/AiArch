import React, { useMemo, useState } from 'react';
import { Calendar, CheckCircle2, ChevronRight, Users } from 'lucide-react';
import type { StaffLeaveItem, StaffSessionItem, StaffSummaryTarget } from './StaffAttendanceDetailModal';
import { addDaysYmd, getTodayIstYmd, toIstYmd } from '../../utils/dateFormat';

export interface RosterStaffOverview {
  id: string;
  fullName: string;
  username: string;
  todayStatus: 'CLOCKED_IN' | 'CLOCKED_OUT' | 'ON_LEAVE' | 'ABSENT';
  accountCreatedAt?: string | null;
}

interface AttendanceSummaryPanelProps {
  staffRoster: RosterStaffOverview[];
  sessions: StaffSessionItem[];
  regularizations: StaffLeaveItem[];
  onSelectStaff: (staff: StaffSummaryTarget) => void;
}

function toDayKey(isoOrDate: string | Date): string {
  return toIstYmd(isoOrDate);
}

export function AttendanceSummaryPanel({
  staffRoster,
  sessions,
  regularizations,
  onSelectStaff,
}: AttendanceSummaryPanelProps) {
  const [rangeDays, setRangeDays] = useState<7 | 30>(7);

  const analytics = useMemo(() => {
    const totalMembers = Math.max(1, staffRoster.length);
    const presentToday = staffRoster.filter(
      (s) => s.todayStatus === 'CLOCKED_IN' || s.todayStatus === 'CLOCKED_OUT'
    ).length;
    const leaveToday = staffRoster.filter((s) => s.todayStatus === 'ON_LEAVE').length;
    const absentToday = staffRoster.filter((s) => s.todayStatus === 'ABSENT').length;
    const pendingRequests = regularizations.filter((r) => (r as any).status === 'PENDING').length;

    const staffByName = new Map(staffRoster.map((s) => [s.fullName, s.id]));
    const sessionUserDay = new Set<string>();
    for (const s of sessions) {
      const uid = s.userId || staffByName.get(s.staffName);
      const k = toDayKey(s.clockInAt);
      if (uid && k) sessionUserDay.add(`${uid}__${k}`);
    }

    const leaveUserDay = new Set<string>();
    for (const r of regularizations) {
      if (r.requestType === 'LEAVE' && r.status === 'APPROVED' && r.targetDate) {
        const uid = r.userId || (r.staffName ? staffByName.get(r.staffName) : undefined);
        const startKey = toDayKey(r.targetDate);
        const endKey = r.endDate ? toDayKey(r.endDate) : startKey;
        if (uid && startKey) {
          let cur = startKey;
          let stepGuard = 0;
          while (cur <= (endKey >= startKey ? endKey : startKey) && stepGuard < 366) {
            leaveUserDay.add(`${uid}__${cur}`);
            cur = addDaysYmd(cur, 1);
            stepGuard += 1;
          }
        }
      }
    }

    const staffCreatedKey = new Map<string, string>();
    for (const st of staffRoster) {
      if (st.accountCreatedAt) {
        const k = toDayKey(st.accountCreatedAt);
        if (k) staffCreatedKey.set(st.id, k);
      }
    }

    const todayKey = getTodayIstYmd();
    const days: Array<{
      key: string;
      label: string;
      dateNum: string;
      presentCount: number;
      leaveCount: number;
      absentCount: number;
      eligibleCount: number;
    }> = [];

    for (let i = rangeDays - 1; i >= 0; i -= 1) {
      const key = addDaysYmd(todayKey, -i);
      const d = new Date(`${key}T00:00:00.000Z`);
      let presentCount = 0;
      let leaveCount = 0;
      let absentCount = 0;
      let eligibleCount = 0;

      for (const st of staffRoster) {
        const createdKey = staffCreatedKey.get(st.id);
        if (createdKey && key < createdKey) continue;
        eligibleCount += 1;
        if (sessionUserDay.has(`${st.id}__${key}`)) {
          presentCount += 1;
        } else if (leaveUserDay.has(`${st.id}__${key}`)) {
          leaveCount += 1;
        } else {
          absentCount += 1;
        }
      }

      days.push({
        key,
        label: d.toLocaleDateString('en-US', { weekday: 'short', timeZone: 'UTC' }),
        dateNum: key.slice(8, 10),
        presentCount,
        leaveCount,
        absentCount,
        eligibleCount,
      });
    }

    // Per-staff insights in selected range (respecting accountCreatedAt lower bound)
    const rangeStartKey = addDaysYmd(todayKey, -(rangeDays - 1));

    const perStaff = staffRoster.map((st) => {
      const createdKey = staffCreatedKey.get(st.id);
      let presentDays = 0;
      let leaveDays = 0;
      let absentDays = 0;
      let eligibleDays = 0;
      for (const day of days) {
        if (createdKey && day.key < createdKey) continue;
        eligibleDays += 1;
        if (sessionUserDay.has(`${st.id}__${day.key}`)) presentDays += 1;
        else if (leaveUserDay.has(`${st.id}__${day.key}`)) leaveDays += 1;
        else absentDays += 1;
      }

      let mins = 0;
      for (const s of sessions) {
        const uid = s.userId || staffByName.get(s.staffName);
        if (uid !== st.id) continue;
        const k = toDayKey(s.clockInAt);
        if (k < rangeStartKey) continue;
        const start = new Date(s.clockInAt).getTime();
        const end = s.clockOutAt ? new Date(s.clockOutAt).getTime() : Date.now();
        if (!Number.isNaN(start) && !Number.isNaN(end)) {
          mins += Math.max(0, Math.round((end - start) / 60000));
        }
      }

      return {
        ...st,
        presentDays,
        leaveDays,
        absentDays,
        eligibleDays,
        hoursText: `${Math.floor(mins / 60)}h ${mins % 60}m`,
        pct: eligibleDays > 0 ? Math.round((presentDays / eligibleDays) * 100) : 0,
      };
    });

    const sortedByPresent = [...perStaff].sort((a, b) => b.presentDays - a.presentDays);
    const mostPresent = sortedByPresent[0] && sortedByPresent[0].presentDays > 0 ? sortedByPresent[0] : null;
    const totalPresentSlots = days.reduce((acc, d) => acc + d.presentCount, 0);
    const totalEligibleSlots = days.reduce((acc, d) => acc + d.eligibleCount, 0);
    const teamAttendancePct =
      totalEligibleSlots > 0 ? Math.round((totalPresentSlots / totalEligibleSlots) * 100) : 0;

    return {
      totalMembers,
      presentToday,
      leaveToday,
      absentToday,
      pendingRequests,
      days,
      perStaff,
      mostPresent,
      teamAttendancePct,
    };
  }, [staffRoster, sessions, regularizations, rangeDays]);

  const kpiCards = [
    { label: 'Total Staff', value: staffRoster.length, color: '#1D1D1F', bg: '#FFFFFF' },
    { label: 'Present Today', value: analytics.presentToday, color: '#027A48', bg: '#E9F7EF' },
    { label: 'On Leave', value: analytics.leaveToday, color: '#B54708', bg: '#FFFAEB' },
    { label: 'Absent', value: analytics.absentToday, color: '#D70015', bg: '#FFF1F2' },
    { label: 'Attendance Sessions', value: sessions.length, color: '#503E26', bg: '#F9F4EF' },
    { label: 'Pending Requests', value: analytics.pendingRequests, color: '#1D1D1F', bg: '#FFFFFF' },
  ];

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }} data-testid="attendance-summary-view">
      {/* KPI Cards */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(135px, 1fr))', gap: '10px' }}>
        {kpiCards.map((c) => (
          <div
            key={c.label}
            style={{
              background: c.bg,
              borderRadius: '14px',
              padding: '14px 16px',
              border: '1px solid rgba(0,0,0,0.05)',
            }}
          >
            <div style={{ fontSize: '12px', color: '#686869', fontWeight: 600 }}>{c.label}</div>
            <div style={{ fontSize: '22px', fontWeight: 800, color: c.color, marginTop: '4px' }}>{c.value}</div>
          </div>
        ))}
      </div>

      {/* Range Selector */}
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
                background: active ? '#503E26' : '#FFFFFF',
                color: active ? '#FFFFFF' : '#1D1D1F',
                fontSize: '12.5px',
                fontWeight: 600,
                cursor: 'pointer',
              }}
            >
              <Calendar size={13} />
              {opt.label}
            </button>
          );
        })}
      </div>

      {/* Chart + Team Insights (responsive grid) */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(280px, 1fr))', gap: '16px' }}>
        <div style={{ background: '#FFFFFF', borderRadius: '16px', padding: '18px', border: '1px solid #F1F1F3' }}>
          <h3 style={{ margin: '0 0 4px', fontSize: '16px', fontWeight: 700, color: '#1D1D1F' }}>
            Team Attendance ({rangeDays === 7 ? '7 Days' : '30 Days'})
          </h3>
          <p style={{ margin: '0 0 12px', fontSize: '12.5px', color: '#686869' }}>
            Overall team presence breakdown.
          </p>

          <div style={{ display: 'flex', gap: '14px', marginBottom: '14px', fontSize: '12px', color: '#686869', flexWrap: 'wrap' }}>
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: '5px' }}>
              <span style={{ width: '10px', height: '10px', borderRadius: '3px', background: '#138A4B' }} /> Present
            </span>
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: '5px' }}>
              <span style={{ width: '10px', height: '10px', borderRadius: '3px', background: '#D97706' }} /> Leave
            </span>
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: '5px' }}>
              <span style={{ width: '10px', height: '10px', borderRadius: '3px', background: '#D70015' }} /> Absent
            </span>
          </div>

          <div
            style={{
              display: 'grid',
              gridTemplateColumns: `repeat(${analytics.days.length}, minmax(0, 1fr))`,
              gap: rangeDays === 7 ? '8px' : '3px',
              alignItems: 'end',
              height: '160px',
              paddingTop: '10px',
              borderBottom: '1px solid #E9E9EB',
            }}
          >
            {analytics.days.map((day) => {
              const maxH = 125;
              const unit = maxH / analytics.totalMembers;
              return (
                <div
                  key={day.key}
                  title={`${day.label} ${day.dateNum}: ${day.presentCount} Present, ${day.leaveCount} Leave, ${day.absentCount} Absent`}
                  style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '5px' }}
                >
                  <div
                    style={{
                      width: '100%',
                      maxWidth: '34px',
                      height: `${maxH}px`,
                      display: 'flex',
                      flexDirection: 'column',
                      justifyContent: 'flex-end',
                      borderRadius: '4px 4px 0 0',
                      overflow: 'hidden',
                      background: '#F9FAFB',
                    }}
                  >
                    {day.absentCount > 0 && (
                      <div style={{ height: `${Math.round(day.absentCount * unit)}px`, background: '#D70015' }} />
                    )}
                    {day.leaveCount > 0 && (
                      <div style={{ height: `${Math.round(day.leaveCount * unit)}px`, background: '#D97706' }} />
                    )}
                    {day.presentCount > 0 && (
                      <div style={{ height: `${Math.round(day.presentCount * unit)}px`, background: '#138A4B' }} />
                    )}
                  </div>
                  {rangeDays === 7 && (
                    <span style={{ fontSize: '10.5px', color: '#4A4A4C', fontWeight: 500, whiteSpace: 'nowrap' }}>
                      {day.label} {day.dateNum}
                    </span>
                  )}
                </div>
              );
            })}
          </div>
          <p style={{ margin: '10px 0 0', fontSize: '11.5px', color: '#686869' }}>
            Present + Leave + Absent = Eligible Staff for each date (excludes days before account creation).
          </p>
        </div>

        {/* Team Insights */}
        <div style={{ background: '#FFFFFF', borderRadius: '16px', padding: '18px', border: '1px solid #F1F1F3', display: 'flex', flexDirection: 'column', gap: '12px' }}>
          <div>
            <h3 style={{ margin: '0 0 4px', fontSize: '16px', fontWeight: 700, color: '#1D1D1F' }}>
              Team Insights
            </h3>
            <p style={{ margin: 0, fontSize: '12.5px', color: '#686869' }}>
              All-over attendance highlights ({rangeDays}d).
            </p>
          </div>

          <div style={{ background: '#F9F4EF', borderRadius: '12px', padding: '14px', display: 'flex', alignItems: 'center', gap: '12px' }}>
            <div style={{ width: '42px', height: '42px', borderRadius: '50%', background: '#FFFFFF', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
              <CheckCircle2 size={20} color="#695132" />
            </div>
            <div>
              <div style={{ fontSize: '12px', fontWeight: 600, color: '#695132' }}>Most Present</div>
              <div style={{ fontSize: '16px', fontWeight: 700, color: '#1D1D1F' }}>
                {analytics.mostPresent ? analytics.mostPresent.fullName : 'No attendance logged'}
              </div>
              <div style={{ fontSize: '12px', color: '#686869' }}>
                {analytics.mostPresent ? `${analytics.mostPresent.presentDays} days (${analytics.mostPresent.hoursText})` : '—'}
              </div>
            </div>
          </div>

          <div style={{ background: '#ECFDF3', borderRadius: '12px', padding: '14px', display: 'flex', alignItems: 'center', gap: '12px' }}>
            <div style={{ width: '42px', height: '42px', borderRadius: '50%', background: '#FFFFFF', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
              <Users size={20} color="#027A48" />
            </div>
            <div>
              <div style={{ fontSize: '12px', fontWeight: 600, color: '#027A48' }}>Overall Team Rate</div>
              <div style={{ fontSize: '16px', fontWeight: 700, color: '#1D1D1F' }}>
                {analytics.teamAttendancePct}% Present
              </div>
              <div style={{ fontSize: '12px', color: '#686869' }}>
                Across {staffRoster.length} active staff members
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Individual Staff Insights */}
      <div style={{ background: '#FFFFFF', borderRadius: '16px', padding: '18px', border: '1px solid #F1F1F3' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '12px', flexWrap: 'wrap', gap: '8px' }}>
          <div>
            <h3 style={{ margin: 0, fontSize: '16px', fontWeight: 700, color: '#1D1D1F' }}>
              Individual Staff Insights
            </h3>
            <p style={{ margin: '2px 0 0', fontSize: '12px', color: '#686869' }}>
              Tap any staff member to view their Red/Green daily chart and session log.
            </p>
          </div>
        </div>

        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(230px, 1fr))', gap: '10px' }}>
          {analytics.perStaff.map((st) => (
            <button
              key={st.id}
              type="button"
              onClick={() =>
                onSelectStaff({
                  userId: st.id,
                  fullName: st.fullName,
                  username: st.username,
                  accountCreatedAt: st.accountCreatedAt,
                })
              }
              style={{
                textAlign: 'left',
                background: '#FAFAFB',
                border: '1px solid #EFEFF2',
                borderRadius: '14px',
                padding: '12px 14px',
                cursor: 'pointer',
                display: 'flex',
                flexDirection: 'column',
                gap: '8px',
              }}
            >
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '10px', minWidth: 0 }}>
                  <span
                    aria-hidden="true"
                    style={{
                      width: '32px',
                      height: '32px',
                      borderRadius: '50%',
                      background: '#F9F4EF',
                      border: '1px solid #EBDECC',
                      color: '#503E26',
                      fontSize: '11px',
                      fontWeight: 700,
                      display: 'inline-flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      flexShrink: 0,
                    }}
                  >
                    {(st.fullName || 'S')
                      .trim()
                      .split(/\s+/)
                      .slice(0, 2)
                      .map((p) => p[0] || '')
                      .join('')
                      .toUpperCase()}
                  </span>
                  <div style={{ minWidth: 0 }}>
                    <div style={{ fontSize: '14px', fontWeight: 700, color: '#1D1D1F', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{st.fullName}</div>
                    <div style={{ fontSize: '11px', color: '#686869' }}>@{st.username} • {st.hoursText}</div>
                  </div>
                </div>
                <ChevronRight size={16} color="#686869" style={{ flexShrink: 0 }} />
              </div>
              <div style={{ display: 'flex', gap: '8px', fontSize: '11.5px', fontWeight: 700, flexWrap: 'wrap' }}>
                <span style={{ color: '#027A48', background: '#ECFDF3', padding: '2px 8px', borderRadius: '999px' }}>
                  {st.presentDays}P
                </span>
                <span style={{ color: '#B42318', background: '#FEF3F2', padding: '2px 8px', borderRadius: '999px' }}>
                  {st.absentDays}A
                </span>
                <span style={{ color: '#B54708', background: '#FFFAEB', padding: '2px 8px', borderRadius: '999px' }}>
                  {st.leaveDays}L
                </span>
                <span style={{ color: '#352618', marginLeft: 'auto' }}>{st.pct}%</span>
              </div>
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}
