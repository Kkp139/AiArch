import React from 'react';
import { X } from 'lucide-react';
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
  onClose: () => void;
}

export function StaffAttendanceDetailModal({
  staff,
  sessions,
  regularizations,
  onClose,
}: StaffAttendanceDetailModalProps) {
  if (!staff) return null;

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

        <AttendanceHistoryView
          staff={staff}
          sessions={sessions}
          regularizations={regularizations}
        />
      </div>
    </div>
  );
}
