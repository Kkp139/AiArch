import React, { useState } from 'react';
import { X, LogOut } from 'lucide-react';
import {
  AttendanceHistoryView,
  type StaffLeaveItem,
  type StaffSessionItem,
  type StaffSummaryTarget,
} from './AttendanceHistoryView';

export type { StaffSummaryTarget, StaffSessionItem, StaffLeaveItem };

interface StaffAttendanceDetailModalProps {
  staff: StaffSummaryTarget | null;
  sessions: StaffSessionItem[];
  regularizations: StaffLeaveItem[];
  onForceClockOut?: (attendanceId: string) => Promise<void> | void;
  onClose: () => void;
}

function toIstYmdLocal(input: string | Date): string {
  const d = typeof input === 'string' ? new Date(input) : input;
  if (Number.isNaN(d.getTime())) return '';
  return new Date(d.getTime() + 330 * 60000).toISOString().slice(0, 10);
}

export function StaffAttendanceDetailModal({
  staff,
  sessions,
  regularizations,
  onForceClockOut,
  onClose,
}: StaffAttendanceDetailModalProps) {
  const [forcing, setForcing] = useState(false);
  if (!staff) return null;

  const todayIst = toIstYmdLocal(new Date());
  const activeOpenSession = sessions.find(
    (s) =>
      !s.clockOutAt &&
      toIstYmdLocal(s.clockInAt) === todayIst &&
      ((s.userId && s.userId === staff.userId) || s.username === staff.username)
  );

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
          maxWidth: '680px',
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
            style={{
              background: '#F4F4F6',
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

        {activeOpenSession && onForceClockOut && (
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: '12px',
              padding: '10px 14px',
              borderRadius: '12px',
              background: '#FFF7ED',
              border: '1px solid #FDBA74',
              fontSize: '12px',
              color: '#7C2D12',
            }}
          >
            <span>
              Active session is currently clocked in. Admin can close it directly if needed (e.g. half-day).
            </span>
            <button
              type="button"
              disabled={forcing}
              onClick={async () => {
                setForcing(true);
                try {
                  await onForceClockOut(activeOpenSession.id);
                } finally {
                  setForcing(false);
                }
              }}
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: '5px',
                padding: '7px 12px',
                borderRadius: '8px',
                border: 'none',
                background: '#C2410C',
                color: '#FFFFFF',
                fontSize: '12px',
                fontWeight: 700,
                cursor: forcing ? 'not-allowed' : 'pointer',
                flexShrink: 0,
              }}
            >
              <LogOut size={13} />
              <span>{forcing ? 'Clocking out...' : 'Force Clock-Out'}</span>
            </button>
          </div>
        )}

        <AttendanceHistoryView
          staff={staff}
          sessions={sessions}
          regularizations={regularizations}
        />
      </div>
    </div>
  );
}
