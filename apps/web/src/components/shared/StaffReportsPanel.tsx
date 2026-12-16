import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Calendar,
  ChevronRight,
  SlidersHorizontal,
  Users,
  X,
} from 'lucide-react';
import { resolveAuthHeaders, type AuthHeadersInput } from '../mobile/mobileAuth';
import { CalendarDatePicker } from './CalendarDatePicker';
import { getTodayIstYmd } from '../../utils/dateFormat';

export interface StaffReportItem {
  userId: string;
  fullName: string;
  username: string;
  attendance: {
    presentDays: number;
    leaveDays: number;
    absentDays: number;
    totalDays: number;
    totalHours: number;
    attendancePct: number;
  };
  updates: {
    submittedCount: number;
    expectedCount: number;
    updatesPct: number;
  };
  verification: {
    totalSubmissions: number;
    approvedCount: number;
    pendingCount: number;
    revisionCount: number;
    verificationPct: number;
  };
  monthlyBreakdown: Array<{
    monthKey: string;
    label: string;
    presentDays: number;
    updatesCount: number;
    verificationsCount: number;
    revisionsCount: number;
    attendancePct: number;
    updatesPct: number;
    verificationPct: number;
  }>;
}

interface StaffReportsPanelProps {
  authHeaders?: Record<string, string>;
  getAuthHeaders?: AuthHeadersInput;
}

type PeriodPreset = 'MONTHLY' | 'QUARTERLY' | 'YEARLY' | 'CUSTOM';

function getPresetRange(preset: PeriodPreset): { from: string; to: string } {
  const toIso = getTodayIstYmd();
  const [y, m] = toIso.split('-').map(Number);
  if (preset === 'MONTHLY') {
    return { from: `${y}-${String(m).padStart(2, '0')}-01`, to: toIso };
  }
  if (preset === 'QUARTERLY') {
    const qStartMonth = Math.floor((m - 1) / 3) * 3 + 1;
    return { from: `${y}-${String(qStartMonth).padStart(2, '0')}-01`, to: toIso };
  }
  return { from: `${y}-01-01`, to: toIso };
}

export function StaffReportsPanel({ authHeaders, getAuthHeaders }: StaffReportsPanelProps) {
  const [period, setPeriod] = useState<PeriodPreset>('MONTHLY');
  const initialRange = useMemo(() => getPresetRange('MONTHLY'), []);
  const [fromDate, setFromDate] = useState(initialRange.from);
  const [toDate, setToDate] = useState(initialRange.to);

  // Dynamic weights
  const [showWeights, setShowWeights] = useState(false);
  const [attWeight, setAttWeight] = useState(40);
  const [updWeight, setUpdWeight] = useState(30);
  const [verifWeight, setVerifWeight] = useState(30);

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [staffList, setStaffList] = useState<StaffReportItem[]>([]);
  const [selectedStaffId, setSelectedStaffId] = useState<string | null>(null);

  const fetchStaffReports = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const headers = resolveAuthHeaders(authHeaders ?? getAuthHeaders);
      const res = await fetch(
        `/api/reports/staff?from=${encodeURIComponent(fromDate)}&to=${encodeURIComponent(toDate)}`,
        { headers }
      );
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data?.error || 'Failed to load staff reports.');
      }
      setStaffList(Array.isArray(data.staff) ? data.staff : []);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load staff reports.');
    } finally {
      setLoading(false);
    }
  }, [authHeaders, getAuthHeaders, fromDate, toDate]);

  useEffect(() => {
    void fetchStaffReports();
  }, [fetchStaffReports]);

  const handlePresetChange = (next: PeriodPreset) => {
    setPeriod(next);
    if (next !== 'CUSTOM') {
      const range = getPresetRange(next);
      setFromDate(range.from);
      setToDate(range.to);
    }
  };

  const weightSum = Math.max(1, attWeight + updWeight + verifWeight);
  const normAtt = Math.round((attWeight / weightSum) * 100);
  const normUpd = Math.round((updWeight / weightSum) * 100);
  const normVerif = Math.max(0, 100 - normAtt - normUpd);

  const rankedStaff = useMemo(() => {
    return staffList
      .map((st) => {
        const overallPct = Math.round(
          (st.attendance.attendancePct * attWeight +
            st.updates.updatesPct * updWeight +
            st.verification.verificationPct * verifWeight) /
            weightSum
        );
        return { ...st, overallPct };
      })
      .sort((a, b) => b.overallPct - a.overallPct);
  }, [staffList, attWeight, updWeight, verifWeight, weightSum]);

  const selectedStaff = useMemo(
    () => rankedStaff.find((s) => s.userId === selectedStaffId) || null,
    [rankedStaff, selectedStaffId]
  );

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }} data-testid="staff-reports-panel">
      {/* Period + Dynamic Weight Controls */}
      <div
        style={{
          background: '#FFFFFF',
          borderRadius: '16px',
          padding: '14px 16px',
          border: '1px solid rgba(0,0,0,0.05)',
          display: 'flex',
          flexDirection: 'column',
          gap: '12px',
        }}
      >
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '10px' }}>
          <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap' }}>
            {([
              { id: 'MONTHLY', label: 'Monthly' },
              { id: 'QUARTERLY', label: 'Quarterly' },
              { id: 'YEARLY', label: 'Yearly' },
              { id: 'CUSTOM', label: 'Custom' },
            ] as const).map((p) => {
              const active = period === p.id;
              return (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => handlePresetChange(p.id)}
                  style={{
                    padding: '7px 12px',
                    borderRadius: '999px',
                    border: active ? 'none' : '1px solid #E5E7EB',
                    background: active ? '#352618' : '#FFFFFF',
                    color: active ? '#FFFFFF' : '#1D1D1F',
                    fontSize: '12px',
                    fontWeight: 700,
                    cursor: 'pointer',
                  }}
                >
                  {p.label}
                </button>
              );
            })}
          </div>

          <button
            type="button"
            onClick={() => setShowWeights((v) => !v)}
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: '6px',
              padding: '7px 12px',
              borderRadius: '10px',
              border: '1px solid #E5DFD5',
              background: showWeights ? '#352618' : '#F9F4EF',
              color: showWeights ? '#FFFFFF' : '#352618',
              fontSize: '12px',
              fontWeight: 700,
              cursor: 'pointer',
            }}
          >
            <SlidersHorizontal size={13} />
            Weights ({normAtt}/{normUpd}/{normVerif}%)
          </button>
        </div>

        {/* Date Range Inputs */}
        <div style={{ display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap' }}>
          <div style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', fontSize: '12px', color: '#686869' }}>
            <Calendar size={14} />
            <span>From:</span>
            <div style={{ width: '140px' }}>
              <CalendarDatePicker
                compact
                ariaLabel="Report from date"
                placeholder="DD-MM-YYYY"
                value={fromDate}
                max={toDate && toDate < getTodayIstYmd() ? toDate : getTodayIstYmd()}
                onChange={(val) => {
                  if (!val) return;
                  const today = getTodayIstYmd();
                  const clamped = val > today ? today : val;
                  setPeriod('CUSTOM');
                  setFromDate(clamped);
                }}
              />
            </div>
          </div>
          <div style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', fontSize: '12px', color: '#686869' }}>
            <span>To:</span>
            <div style={{ width: '140px' }}>
              <CalendarDatePicker
                compact
                ariaLabel="Report to date"
                placeholder="DD-MM-YYYY"
                value={toDate}
                min={fromDate || undefined}
                max={getTodayIstYmd()}
                onChange={(val) => {
                  if (!val) return;
                  const today = getTodayIstYmd();
                  const clamped = val > today ? today : val;
                  setPeriod('CUSTOM');
                  setToDate(clamped);
                }}
              />
            </div>
          </div>
        </div>

        {/* Dynamic Weightage Sliders */}
        {showWeights && (
          <div
            style={{
              background: '#FAFAFB',
              borderRadius: '12px',
              padding: '12px 14px',
              border: '1px solid #EFEFF2',
              display: 'flex',
              flexDirection: 'column',
              gap: '10px',
            }}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '8px' }}>
              <span style={{ fontSize: '12.5px', fontWeight: 700, color: '#352618' }}>
                Dynamic Performance Formula (Auto-normalizes to 100%)
              </span>
              <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap' }}>
                {[
                  { label: 'Balanced 40/30/30', a: 40, u: 30, v: 30 },
                  { label: 'Attendance 50/25/25', a: 50, u: 25, v: 25 },
                  { label: 'Design Quality 25/25/50', a: 25, u: 25, v: 50 },
                ].map((preset) => (
                  <button
                    key={preset.label}
                    type="button"
                    onClick={() => {
                      setAttWeight(preset.a);
                      setUpdWeight(preset.u);
                      setVerifWeight(preset.v);
                    }}
                    style={{
                      padding: '4px 8px',
                      borderRadius: '999px',
                      border: '1px solid #E5DFD5',
                      background: '#FFFFFF',
                      fontSize: '11px',
                      fontWeight: 600,
                      color: '#352618',
                      cursor: 'pointer',
                    }}
                  >
                    {preset.label}
                  </button>
                ))}
              </div>
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(170px, 1fr))', gap: '12px' }}>
              <label style={{ fontSize: '12px', fontWeight: 600, color: '#1D1D1F' }}>
                Attendance ({normAtt}%)
                <input
                  type="range"
                  min={0}
                  max={100}
                  value={attWeight}
                  onChange={(e) => setAttWeight(Number(e.target.value))}
                  style={{ width: '100%', accentColor: '#248A3D' }}
                />
              </label>
              <label style={{ fontSize: '12px', fontWeight: 600, color: '#1D1D1F' }}>
                Daily Updates ({normUpd}%)
                <input
                  type="range"
                  min={0}
                  max={100}
                  value={updWeight}
                  onChange={(e) => setUpdWeight(Number(e.target.value))}
                  style={{ width: '100%', accentColor: '#BF935A' }}
                />
              </label>
              <label style={{ fontSize: '12px', fontWeight: 600, color: '#1D1D1F' }}>
                Design &amp; Revisions ({normVerif}%)
                <input
                  type="range"
                  min={0}
                  max={100}
                  value={verifWeight}
                  onChange={(e) => setVerifWeight(Number(e.target.value))}
                  style={{ width: '100%', accentColor: '#352618' }}
                />
              </label>
            </div>
          </div>
        )}
      </div>

      {error && (
        <div style={{ padding: '12px 14px', borderRadius: '12px', background: '#FEF3F2', color: '#B42318', fontSize: '13px', fontWeight: 600 }}>
          {error}
        </div>
      )}

      {/* Staff Comparison List */}
      {loading ? (
        <div style={{ padding: '32px', textAlign: 'center', color: '#686869', fontSize: '13px', background: '#FFFFFF', borderRadius: '16px' }}>
          Calculating staff performance reports...
        </div>
      ) : rankedStaff.length === 0 ? (
        <div style={{ padding: '36px 20px', textAlign: 'center', background: '#FFFFFF', borderRadius: '16px' }}>
          <Users size={34} color="#BF935A" style={{ margin: '0 auto 8px' }} />
          <div style={{ fontSize: '14.5px', fontWeight: 700, color: '#1D1D1F' }}>No active staff found</div>
        </div>
      ) : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
          {rankedStaff.map((st) => {
            const barColor = st.overallPct >= 75 ? '#248A3D' : st.overallPct >= 50 ? '#BF935A' : '#DF3344';
            return (
              <button
                key={st.userId}
                type="button"
                onClick={() => setSelectedStaffId(st.userId)}
                style={{
                  width: '100%',
                  textAlign: 'left',
                  background: '#FFFFFF',
                  borderRadius: '16px',
                  padding: '14px 16px',
                  border: '1px solid rgba(0,0,0,0.06)',
                  cursor: 'pointer',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '10px',
                }}
              >
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '10px' }}>
                  <div style={{ minWidth: 0 }}>
                    <div style={{ fontSize: '15px', fontWeight: 700, color: '#0C0C0D' }}>{st.fullName}</div>
                    <div style={{ fontSize: '11.5px', color: '#686869' }}>
                      @{st.username} • {st.attendance.presentDays}d Present • {st.updates.submittedCount} Updates • {st.verification.totalSubmissions} Designs ({st.verification.revisionCount} Rev)
                    </div>
                  </div>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexShrink: 0 }}>
                    <span style={{ fontSize: '20px', fontWeight: 800, color: barColor }}>{st.overallPct}%</span>
                    <ChevronRight size={16} color="#86868B" />
                  </div>
                </div>

                {/* Progress Bar */}
                <div style={{ width: '100%', height: '7px', borderRadius: '999px', background: '#F2EFEA', overflow: 'hidden' }}>
                  <div style={{ width: `${st.overallPct}%`, height: '100%', background: barColor, borderRadius: '999px' }} />
                </div>

                {/* Sub-Metric Pills */}
                <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap', fontSize: '11.5px', fontWeight: 700 }}>
                  <span style={{ background: '#ECFDF3', color: '#027A48', padding: '3px 9px', borderRadius: '999px' }}>
                    Attendance: {st.attendance.attendancePct}%
                  </span>
                  <span style={{ background: '#F9F4EF', color: '#695132', padding: '3px 9px', borderRadius: '999px' }}>
                    Updates: {st.updates.updatesPct}%
                  </span>
                  <span style={{ background: '#EFF8FF', color: '#175CD3', padding: '3px 9px', borderRadius: '999px' }}>
                    Design Quality: {st.verification.verificationPct}%
                  </span>
                </div>
              </button>
            );
          })}
        </div>
      )}

      {/* Staff Detail Performance Dashboard Modal */}
      {selectedStaff && (
        <div
          style={{
            position: 'fixed',
            inset: 0,
            zIndex: 1150,
            background: 'rgba(12, 12, 13, 0.56)',
            backdropFilter: 'blur(4px)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            padding: '16px',
          }}
          onClick={() => setSelectedStaffId(null)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            style={{
              width: '100%',
              maxWidth: '700px',
              maxHeight: '90vh',
              overflowY: 'auto',
              background: '#FFFFFF',
              borderRadius: '20px',
              padding: '20px',
              boxShadow: '0 24px 64px rgba(0,0,0,0.24)',
              display: 'flex',
              flexDirection: 'column',
              gap: '16px',
            }}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: '12px' }}>
              <div>
                <h3 style={{ margin: 0, fontSize: '18px', fontWeight: 800, color: '#1D1D1F' }}>
                  {selectedStaff.fullName} — Performance Dashboard
                </h3>
                <p style={{ margin: '2px 0 0', fontSize: '12px', color: '#686869' }}>
                  @{selectedStaff.username} • {fromDate} to {toDate}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setSelectedStaffId(null)}
                style={{ width: '32px', height: '32px', borderRadius: '50%', border: 'none', background: '#F4F4F6', cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center' }}
              >
                <X size={16} />
              </button>
            </div>

            {/* 4 KPI Cards */}
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(135px, 1fr))', gap: '10px' }}>
              <div style={{ background: '#F9F4EF', borderRadius: '12px', padding: '12px' }}>
                <div style={{ fontSize: '11.5px', fontWeight: 600, color: '#695132' }}>Overall Score</div>
                <div style={{ fontSize: '22px', fontWeight: 800, color: '#352618' }}>{selectedStaff.overallPct}%</div>
                <div style={{ fontSize: '11px', color: '#686869' }}>Weighted ({normAtt}/{normUpd}/{normVerif})</div>
              </div>
              <div style={{ background: '#ECFDF3', borderRadius: '12px', padding: '12px' }}>
                <div style={{ fontSize: '11.5px', fontWeight: 600, color: '#027A48' }}>Attendance</div>
                <div style={{ fontSize: '22px', fontWeight: 800, color: '#027A48' }}>{selectedStaff.attendance.attendancePct}%</div>
                <div style={{ fontSize: '11px', color: '#027A48' }}>
                  {selectedStaff.attendance.presentDays}P / {selectedStaff.attendance.absentDays}A / {selectedStaff.attendance.leaveDays}L ({selectedStaff.attendance.totalHours}h)
                </div>
              </div>
              <div style={{ background: '#FFFAEB', borderRadius: '12px', padding: '12px' }}>
                <div style={{ fontSize: '11.5px', fontWeight: 600, color: '#B54708' }}>Daily Updates</div>
                <div style={{ fontSize: '22px', fontWeight: 800, color: '#B54708' }}>{selectedStaff.updates.updatesPct}%</div>
                <div style={{ fontSize: '11px', color: '#B54708' }}>
                  {selectedStaff.updates.submittedCount} / {selectedStaff.updates.expectedCount} slots
                </div>
              </div>
              <div style={{ background: '#EFF8FF', borderRadius: '12px', padding: '12px' }}>
                <div style={{ fontSize: '11.5px', fontWeight: 600, color: '#175CD3' }}>Design Verification</div>
                <div style={{ fontSize: '22px', fontWeight: 800, color: '#175CD3' }}>{selectedStaff.verification.verificationPct}%</div>
                <div style={{ fontSize: '11px', color: '#175CD3' }}>
                  {selectedStaff.verification.approvedCount} Approved • {selectedStaff.verification.revisionCount} Revisions
                </div>
              </div>
            </div>

            {/* Category Breakdown Graph */}
            <div style={{ background: '#FAFAFB', borderRadius: '14px', padding: '14px', border: '1px solid #EFEFF2' }}>
              <div style={{ fontSize: '13px', fontWeight: 700, color: '#1D1D1F', marginBottom: '10px' }}>
                Category Performance Breakdown
              </div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
                {[
                  { label: 'Attendance', pct: selectedStaff.attendance.attendancePct, color: '#248A3D' },
                  { label: 'Daily Work Updates', pct: selectedStaff.updates.updatesPct, color: '#BF935A' },
                  { label: 'Design Verification & Low Revisions', pct: selectedStaff.verification.verificationPct, color: '#175CD3' },
                ].map((bar) => (
                  <div key={bar.label}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '12px', fontWeight: 600, marginBottom: '4px' }}>
                      <span>{bar.label}</span>
                      <span style={{ color: bar.color }}>{bar.pct}%</span>
                    </div>
                    <div style={{ width: '100%', height: '10px', borderRadius: '999px', background: '#EAE8E4', overflow: 'hidden' }}>
                      <div style={{ width: `${bar.pct}%`, height: '100%', background: bar.color, borderRadius: '999px' }} />
                    </div>
                  </div>
                ))}
              </div>
            </div>

            {/* Monthly Trend Graph */}
            <div style={{ background: '#FAFAFB', borderRadius: '14px', padding: '14px', border: '1px solid #EFEFF2' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '10px', flexWrap: 'wrap', gap: '8px' }}>
                <span style={{ fontSize: '13px', fontWeight: 700, color: '#1D1D1F' }}>
                  Monthly Performance Graph
                </span>
                <div style={{ display: 'flex', gap: '10px', fontSize: '11px', color: '#686869' }}>
                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: '4px' }}>
                    <span style={{ width: '8px', height: '8px', borderRadius: '2px', background: '#248A3D' }} /> Attendance
                  </span>
                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: '4px' }}>
                    <span style={{ width: '8px', height: '8px', borderRadius: '2px', background: '#BF935A' }} /> Updates
                  </span>
                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: '4px' }}>
                    <span style={{ width: '8px', height: '8px', borderRadius: '2px', background: '#175CD3' }} /> Design
                  </span>
                </div>
              </div>

              <div
                style={{
                  display: 'grid',
                  gridTemplateColumns: `repeat(${Math.max(1, selectedStaff.monthlyBreakdown.length)}, minmax(52px, 1fr))`,
                  gap: '10px',
                  alignItems: 'end',
                  overflowX: 'auto',
                  paddingTop: '10px',
                }}
              >
                {selectedStaff.monthlyBreakdown.map((m) => (
                  <div key={m.monthKey} style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '6px' }}>
                    <div style={{ display: 'flex', alignItems: 'flex-end', gap: '4px', height: '110px', borderBottom: '1px solid #E5E7EB', paddingBottom: '2px' }}>
                      <div
                        title={`Attendance: ${m.attendancePct}% (${m.presentDays}d)`}
                        style={{ width: '10px', height: `${Math.max(4, Math.round(m.attendancePct * 1.05))}px`, background: '#248A3D', borderRadius: '3px 3px 0 0' }}
                      />
                      <div
                        title={`Updates: ${m.updatesPct}% (${m.updatesCount})`}
                        style={{ width: '10px', height: `${Math.max(4, Math.round(m.updatesPct * 1.05))}px`, background: '#BF935A', borderRadius: '3px 3px 0 0' }}
                      />
                      <div
                        title={`Design: ${m.verificationPct}% (${m.verificationsCount} designs, ${m.revisionsCount} rev)`}
                        style={{ width: '10px', height: `${Math.max(4, Math.round(m.verificationPct * 1.05))}px`, background: '#175CD3', borderRadius: '3px 3px 0 0' }}
                      />
                    </div>
                    <span style={{ fontSize: '10.5px', fontWeight: 600, color: '#4A4A4C', whiteSpace: 'nowrap' }}>
                      {m.label}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
