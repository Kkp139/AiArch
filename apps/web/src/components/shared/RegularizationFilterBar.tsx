import React from 'react';
import { Filter, RotateCcw } from 'lucide-react';
import { CalendarDatePicker } from './CalendarDatePicker';
import {
  DEFAULT_REGULARIZATION_FILTERS,
  PeriodPreset,
  RegularizationFilterState,
  StatusFilterValue,
} from '../../utils/dateFilters';

export interface StaffFilterOption {
  id: string;
  name: string;
}

interface RegularizationFilterBarProps {
  filters: RegularizationFilterState;
  onChange: (next: RegularizationFilterState) => void;
  staffOptions: StaffFilterOption[];
  showStaffFilter?: boolean;
  totalCount: number;
  approvedCount: number;
  pendingCount: number;
  rangeError?: string;
  maxDate?: string;
}

export const RegularizationFilterBar: React.FC<RegularizationFilterBarProps> = ({
  filters,
  onChange,
  staffOptions,
  showStaffFilter = true,
  totalCount,
  approvedCount,
  pendingCount,
  rangeError,
  maxDate,
}) => {
  const isModified =
    filters.staffId !== 'ALL' ||
    filters.period !== 'ALL' ||
    filters.status !== 'ALL' ||
    filters.customFrom !== '' ||
    filters.customTo !== '';

  const selectStyle: React.CSSProperties = {
    padding: '7px 10px',
    borderRadius: '9px',
    border: '1px solid #DFDBD4',
    background: '#FFFFFF',
    fontSize: '12.5px',
    fontWeight: 600,
    color: '#2B241D',
    cursor: 'pointer',
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '8px', width: '100%' }}>
      <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '8px' }}>
        <span style={{ display: 'inline-flex', alignItems: 'center', gap: '4px', fontSize: '12px', fontWeight: 700, color: '#6E675F' }}>
          <Filter size={13} />
          Filters:
        </span>

        {showStaffFilter && (
          <select
            aria-label="Filter by staff member"
            value={filters.staffId}
            onChange={(e) => onChange({ ...filters, staffId: e.target.value })}
            style={selectStyle}
          >
            <option value="ALL">All Staff</option>
            {staffOptions.map((st) => (
              <option key={st.id} value={st.id}>
                {st.name}
              </option>
            ))}
          </select>
        )}

        <select
          aria-label="Filter by date period"
          value={filters.period}
          onChange={(e) =>
            onChange({
              ...filters,
              period: e.target.value as PeriodPreset,
              ...(e.target.value !== 'CUSTOM' ? { customFrom: '', customTo: '' } : {}),
            })
          }
          style={selectStyle}
        >
          <option value="ALL">All Time</option>
          <option value="LAST_7">Last 7 Days</option>
          <option value="LAST_30">Last 30 Days</option>
          <option value="THIS_MONTH">This Month</option>
          <option value="THIS_YEAR">This Year</option>
          <option value="CUSTOM">Custom Range</option>
        </select>

        {filters.period === 'CUSTOM' && (
          <div style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap' }}>
            <div style={{ width: '145px' }}>
              <CalendarDatePicker
                compact
                allowClear
                ariaLabel="Custom range from date"
                placeholder="DD-MM-YYYY"
                value={filters.customFrom}
                max={filters.customTo && (!maxDate || filters.customTo < maxDate) ? filters.customTo : maxDate}
                onChange={(val) => {
                  const clamped = maxDate && val && val > maxDate ? maxDate : val;
                  onChange({ ...filters, customFrom: clamped });
                }}
              />
            </div>
            <span style={{ fontSize: '12px', color: '#6E675F', fontWeight: 600 }}>to</span>
            <div style={{ width: '145px' }}>
              <CalendarDatePicker
                compact
                allowClear
                ariaLabel="Custom range to date"
                placeholder="DD-MM-YYYY"
                value={filters.customTo}
                min={filters.customFrom || undefined}
                max={maxDate}
                onChange={(val) => {
                  const clamped = maxDate && val && val > maxDate ? maxDate : val;
                  onChange({ ...filters, customTo: clamped });
                }}
              />
            </div>
          </div>
        )}

        <select
          aria-label="Filter by status"
          value={filters.status}
          onChange={(e) => onChange({ ...filters, status: e.target.value as StatusFilterValue })}
          style={selectStyle}
        >
          <option value="ALL">All Status</option>
          <option value="PENDING">Pending</option>
          <option value="APPROVED">Approved</option>
          <option value="REJECTED">Rejected</option>
        </select>

        {isModified && (
          <button
            type="button"
            onClick={() => onChange({ ...DEFAULT_REGULARIZATION_FILTERS })}
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: '4px',
              padding: '7px 10px',
              borderRadius: '9px',
              border: '1px solid #E5D6D2',
              background: '#FFFDF9',
              color: '#8C3B2B',
              fontSize: '12px',
              fontWeight: 700,
              cursor: 'pointer',
            }}
          >
            <RotateCcw size={12} />
            <span>Reset</span>
          </button>
        )}

        <span
          style={{
            marginLeft: 'auto',
            fontSize: '11.5px',
            fontWeight: 700,
            color: '#5A5248',
            background: '#F5F2EC',
            padding: '5px 10px',
            borderRadius: '999px',
          }}
        >
          Showing {totalCount} ({approvedCount} Approved • {pendingCount} Pending)
        </span>
      </div>

      {rangeError && (
        <div style={{ fontSize: '12px', fontWeight: 700, color: '#B42318' }}>
          {rangeError}
        </div>
      )}
    </div>
  );
};
