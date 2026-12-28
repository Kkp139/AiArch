import React, { useMemo, useState } from 'react';
import { Search } from 'lucide-react';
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

function getInitials(name: string): string {
  return (name || 'S')
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((p) => p[0] || '')
    .join('')
    .toUpperCase();
}

export function AttendanceSummaryPanel({
  staffRoster,
  sessions,
  regularizations,
  onSelectStaff,
}: AttendanceSummaryPanelProps) {
  const [rangeDays, setRangeDays] = useState<7 | 14 | 30>(7);
  const [selectedStaffId, setSelectedStaffId] = useState<string>('ALL');
  const [searchQuery, setSearchQuery] = useState<string>('');

  const scopedStaffRoster = useMemo(
    () =>
      selectedStaffId === 'ALL'
        ? staffRoster
        : staffRoster.filter((s) => s.id === selectedStaffId),
    [staffRoster, selectedStaffId]
  );

  const analytics = useMemo(() => {
    const totalMembers = Math.max(1, scopedStaffRoster.length);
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

      for (const st of scopedStaffRoster) {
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

    const perStaff = scopedStaffRoster.map((st) => {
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
      return { ...st, presentDays, leaveDays, absentDays, eligibleDays };
    });

    const sortedByPresent = [...perStaff].sort((a, b) => b.presentDays - a.presentDays);
    const sortedByLeave = [...perStaff].sort((a, b) => b.leaveDays - a.leaveDays);
    const mostPresent =
      sortedByPresent[0] && sortedByPresent[0].presentDays > 0 ? sortedByPresent[0] : null;
    const mostOnLeave =
      sortedByLeave[0] && sortedByLeave[0].leaveDays > 0 ? sortedByLeave[0] : null;

    return { totalMembers, days, perStaff, mostPresent, mostOnLeave };
  }, [staffRoster, scopedStaffRoster, sessions, regularizations, rangeDays]);

  const visibleStaffCards = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return analytics.perStaff;
    return analytics.perStaff.filter(
      (s) =>
        s.fullName.toLowerCase().includes(q) ||
        (s.username || '').toLowerCase().includes(q)
    );
  }, [analytics.perStaff, searchQuery]);

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }} data-testid="attendance-summary-view">
      {/* Top Row: Title + Staff Filter (Figma 03.06 Desktop & Mobile) */}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '12px', flexWrap: 'wrap' }}>
        <h3 style={{ margin: 0, fontSize: '16px', fontWeight: 700, color: '#1D1D1F' }}>
          Attendance Summary
        </h3>
        <select
          aria-label="Filter summary by staff"
          data-testid="summary-staff-filter"
          className="uatt-status-select"
          value={selectedStaffId}
          onChange={(e) => setSelectedStaffId(e.target.value)}
          style={{ width: 'auto', minWidth: '140px', height: '38px' }}
        >
          <option value="ALL">All staff</option>
          {staffRoster.map((st) => (
            <option key={st.id} value={st.id}>
              {st.fullName}
            </option>
          ))}
        </select>
      </div>

      {/* Main 2-Column Analytics Grid: Stacked Bar Chart + Team Insights */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(290px, 1fr))', gap: '18px', alignItems: 'start' }}>
        {/* Stacked Rounded Bar Chart Card */}
        <div
          style={{
            background: '#FFFFFF',
            borderRadius: '16px',
            padding: '18px 16px 14px',
            border: '1px solid #EAEAEA',
          }}
        >
          <div
            style={{
              display: 'grid',
              gridTemplateColumns: `repeat(${analytics.days.length}, minmax(0, 1fr))`,
              gap: rangeDays === 7 ? '10px' : '4px',
              alignItems: 'end',
              height: '150px',
            }}
          >
            {analytics.days.map((day) => {
              const maxH = 118;
              const unit = maxH / analytics.totalMembers;
              return (
                <div
                  key={day.key}
                  title={`${day.label} ${day.dateNum}: ${day.presentCount} Present, ${day.leaveCount} Leave, ${day.absentCount} Absent`}
                  style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '6px' }}
                >
                  <div
                    style={{
                      width: '100%',
                      maxWidth: rangeDays === 7 ? '18px' : '10px',
                      height: `${maxH}px`,
                      display: 'flex',
                      flexDirection: 'column',
                      justifyContent: 'flex-end',
                      borderRadius: '6px',
                      overflow: 'hidden',
                      background: '#F4F4F6',
                    }}
                  >
                    {day.absentCount > 0 && (
                      <div style={{ height: `${Math.round(day.absentCount * unit)}px`, background: '#D70015' }} />
                    )}
                    {day.leaveCount > 0 && (
                      <div style={{ height: `${Math.round(day.leaveCount * unit)}px`, background: '#E69138' }} />
                    )}
                    {day.presentCount > 0 && (
                      <div style={{ height: `${Math.round(day.presentCount * unit)}px`, background: '#138A4B' }} />
                    )}
                  </div>
                  {rangeDays === 7 && (
                    <div style={{ textAlign: 'center', lineHeight: 1.2 }}>
                      <div style={{ fontSize: '11px', fontWeight: 600, color: '#4A4A4C' }}>
                        {day.dateNum}
                      </div>
                      <div style={{ fontSize: '10.5px', color: '#686869' }}>{day.label}</div>
                    </div>
                  )}
                </div>
              );
            })}
          </div>

          <div
            style={{
              display: 'flex',
              justifyContent: 'center',
              gap: '16px',
              marginTop: '14px',
              fontSize: '12px',
              color: '#686869',
              flexWrap: 'wrap',
            }}
          >
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: '5px' }}>
              <span style={{ width: '9px', height: '9px', borderRadius: '3px', background: '#138A4B' }} />
              Present
            </span>
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: '5px' }}>
              <span style={{ width: '9px', height: '9px', borderRadius: '3px', background: '#E69138' }} />
              Leave
            </span>
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: '5px' }}>
              <span style={{ width: '9px', height: '9px', borderRadius: '3px', background: '#D70015' }} />
              Absent
            </span>
          </div>
        </div>

        {/* Team Insights Section (Figma 03.06) */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '10px', flexWrap: 'wrap' }}>
            <h3 style={{ margin: 0, fontSize: '16px', fontWeight: 700, color: '#1D1D1F' }}>
              Team Insights
            </h3>
            <select
              aria-label="Select summary range"
              data-testid="summary-range-select"
              className="uatt-status-select"
              value={rangeDays}
              onChange={(e) => setRangeDays(Number(e.target.value) as 7 | 14 | 30)}
              style={{ width: 'auto', minWidth: '132px', height: '38px' }}
            >
              <option value={7}>Last 7 days</option>
              <option value={14}>Last 14 days</option>
              <option value={30}>Last 1 month</option>
            </select>
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr) minmax(0, 1fr)', gap: '12px' }}>
            <div
              style={{
                background: '#ECFDF3',
                borderRadius: '14px',
                padding: '14px',
                display: 'flex',
                flexDirection: 'column',
                gap: '10px',
              }}
            >
              <div style={{ fontSize: '12.5px', fontWeight: 700, color: '#027A48' }}>
                Most Present
              </div>
              <div style={{ display: 'flex', alignItems: 'center', gap: '10px', minWidth: 0 }}>
                <span
                  aria-hidden="true"
                  style={{
                    width: '34px',
                    height: '34px',
                    borderRadius: '50%',
                    background: '#FFFFFF',
                    color: '#1D1D1F',
                    fontSize: '12px',
                    fontWeight: 700,
                    display: 'inline-flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    flexShrink: 0,
                  }}
                >
                  {analytics.mostPresent ? getInitials(analytics.mostPresent.fullName) : '—'}
                </span>
                <div style={{ minWidth: 0 }}>
                  <div style={{ fontSize: '13.5px', fontWeight: 700, color: '#1D1D1F', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                    {analytics.mostPresent ? analytics.mostPresent.fullName : 'No logs yet'}
                  </div>
                  <div style={{ fontSize: '12px', color: '#4A4A4C' }}>
                    {analytics.mostPresent ? `${analytics.mostPresent.presentDays} days` : '—'}
                  </div>
                </div>
              </div>
            </div>

            <div
              style={{
                background: '#F7F1E9',
                borderRadius: '14px',
                padding: '14px',
                display: 'flex',
                flexDirection: 'column',
                gap: '10px',
              }}
            >
              <div style={{ fontSize: '12.5px', fontWeight: 700, color: '#503E26' }}>
                Most On Leave
              </div>
              <div style={{ display: 'flex', alignItems: 'center', gap: '10px', minWidth: 0 }}>
                <span
                  aria-hidden="true"
                  style={{
                    width: '34px',
                    height: '34px',
                    borderRadius: '50%',
                    background: '#FFFFFF',
                    color: '#1D1D1F',
                    fontSize: '12px',
                    fontWeight: 700,
                    display: 'inline-flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    flexShrink: 0,
                  }}
                >
                  {analytics.mostOnLeave ? getInitials(analytics.mostOnLeave.fullName) : '—'}
                </span>
                <div style={{ minWidth: 0 }}>
                  <div style={{ fontSize: '13.5px', fontWeight: 700, color: '#1D1D1F', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                    {analytics.mostOnLeave ? analytics.mostOnLeave.fullName : 'None'}
                  </div>
                  <div style={{ fontSize: '12px', color: '#4A4A4C' }}>
                    {analytics.mostOnLeave ? `${analytics.mostOnLeave.leaveDays} days` : '0 days'}
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Full-Width Pill Search Bar */}
      <div className="uatt-search-pill" style={{ flex: '0 0 auto' }}>
        <Search size={16} color="#686869" style={{ flexShrink: 0 }} />
        <input
          type="text"
          placeholder="Search staff"
          value={searchQuery}
          onChange={(e) => setSearchQuery(e.target.value)}
          className="uatt-search-pill-input"
          aria-label="Search staff summary"
        />
      </div>

      {/* Staff Summary Section */}
      <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
        <div style={{ fontSize: '13px', fontWeight: 600, color: '#686869' }}>Staff Summary</div>
        {visibleStaffCards.length === 0 ? (
          <div
            data-testid="summary-staff-empty"
            style={{
              background: '#FFFFFF',
              border: '1px solid #EAEAEA',
              borderRadius: '14px',
              padding: '28px 16px',
              textAlign: 'center',
              color: '#686869',
              fontSize: '13.5px',
            }}
          >
            No staff members match your search.
          </div>
        ) : (
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(260px, 1fr))', gap: '12px' }}>
          {visibleStaffCards.map((st) => (
            <button
              key={st.id}
              type="button"
              className="uatt-mobile-card"
              onClick={() =>
                onSelectStaff({
                  userId: st.id,
                  fullName: st.fullName,
                  username: st.username,
                  accountCreatedAt: st.accountCreatedAt,
                })
              }
              style={{
                padding: '14px 16px',
                borderRadius: '14px',
                gap: '12px',
                cursor: 'pointer',
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: '10px', minWidth: 0 }}>
                <span className="uatt-avatar-circle" aria-hidden="true">
                  {getInitials(st.fullName)}
                </span>
                <div style={{ fontSize: '14px', fontWeight: 700, color: '#1D1D1F', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                  {st.fullName}
                </div>
              </div>
              <div
                style={{
                  display: 'grid',
                  gridTemplateColumns: 'repeat(3, minmax(0, 1fr))',
                  gap: '8px',
                  borderTop: '1px solid #F1F1F3',
                  paddingTop: '10px',
                }}
              >
                <div>
                  <div style={{ fontSize: '11.5px', color: '#686869' }}>Present</div>
                  <div data-testid={`summary-staff-present-${st.id}`} style={{ fontSize: '15px', fontWeight: 700, color: '#1D1D1F', marginTop: '2px' }}>
                    {st.presentDays}
                  </div>
                </div>
                <div>
                  <div style={{ fontSize: '11.5px', color: '#686869' }}>Absent</div>
                  <div data-testid={`summary-staff-absent-${st.id}`} style={{ fontSize: '15px', fontWeight: 700, color: '#1D1D1F', marginTop: '2px' }}>
                    {st.absentDays}
                  </div>
                </div>
                <div>
                  <div style={{ fontSize: '11.5px', color: '#686869' }}>Leave</div>
                  <div data-testid={`summary-staff-leave-${st.id}`} style={{ fontSize: '15px', fontWeight: 700, color: '#1D1D1F', marginTop: '2px' }}>
                    {st.leaveDays}
                  </div>
                </div>
              </div>
            </button>
          ))}
        </div>
        )}
      </div>
    </div>
  );
}
