import React from 'react';
import { Calendar, Filter, RotateCcw } from 'lucide-react';
import { CalendarDatePicker } from './CalendarDatePicker';
import {
  DEFAULT_TARGET_FILTERS,
  isTargetFilterActive,
  type TargetDatePreset,
  type TargetFilterState,
  type TargetSortOrder,
} from '../../utils/targetFilters';

export interface TargetFilterOption {
  id: string;
  label: string;
}

export interface TargetFilterBarProps {
  filters: TargetFilterState;
  onChange: (next: TargetFilterState) => void;
  staffOptions?: TargetFilterOption[];
  projectOptions?: TargetFilterOption[];
  showStaffFilter?: boolean;
  totalCount: number;
  rangeError?: string | null;
  compact?: boolean;
}

const DATE_PRESETS: Array<{ value: TargetDatePreset; label: string }> = [
  { value: 'ALL', label: 'All Dates' },
  { value: 'OVERDUE', label: 'Overdue' },
  { value: 'TODAY', label: 'Today' },
  { value: 'THIS_WEEK', label: 'This Week' },
  { value: 'THIS_MONTH', label: 'This Month' },
  { value: 'CUSTOM', label: 'Custom Range' },
];

export const TargetFilterBar: React.FC<TargetFilterBarProps> = ({
  filters,
  onChange,
  staffOptions = [],
  projectOptions = [],
  showStaffFilter = false,
  totalCount,
  rangeError,
  compact = false,
}) => {
  const active = isTargetFilterActive(filters);

  return (
    <div
      data-testid="target-filter-bar"
      style={{
        display: 'flex',
        flexDirection: 'column',
        gap: compact ? '8px' : '10px',
        width: '100%',
      }}
    >
      {/* Quick Date Preset Pills */}
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          gap: '6px',
          flexWrap: 'wrap',
        }}
      >
        <span
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            gap: '4px',
            fontSize: compact ? '11.5px' : '12px',
            fontWeight: 700,
            color: '#6E675F',
            marginRight: '2px',
          }}
        >
          <Calendar size={13} /> Date:
        </span>
        {DATE_PRESETS.map((preset) => {
          const isSelected = filters.datePreset === preset.value;
          return (
            <button
              key={preset.value}
              type="button"
              data-testid={`target-date-preset-${preset.value}`}
              onClick={() =>
                onChange({
                  ...filters,
                  datePreset: preset.value,
                  ...(preset.value !== 'CUSTOM' ? { customFrom: '', customTo: '' } : {}),
                })
              }
              style={{
                padding: compact ? '5px 10px' : '6px 12px',
                borderRadius: '999px',
                border: isSelected ? '1px solid #352618' : '1px solid #DFDBD4',
                background: isSelected ? '#352618' : '#FFFFFF',
                color: isSelected ? '#FFFFFF' : '#4A433B',
                fontSize: compact ? '11.5px' : '12px',
                fontWeight: isSelected ? 700 : 600,
                cursor: 'pointer',
              }}
            >
              {preset.label}
            </button>
          );
        })}
      </div>

      {/* Custom Date Range + Structured Dropdowns */}
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          flexWrap: 'wrap',
          gap: '8px',
        }}
      >
        {filters.datePreset === 'CUSTOM' && (
          <div style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap' }}>
            <div style={{ width: compact ? '132px' : '148px' }}>
              <CalendarDatePicker
                compact
                allowClear
                ariaLabel="Target filter from date"
                placeholder="DD-MM-YYYY"
                value={filters.customFrom}
                max={filters.customTo || undefined}
                onChange={(nextIso) => onChange({ ...filters, customFrom: nextIso })}
                testId="target-filter-from"
              />
            </div>
            <span style={{ fontSize: '12px', color: '#8A8175', fontWeight: 600 }}>to</span>
            <div style={{ width: compact ? '132px' : '148px' }}>
              <CalendarDatePicker
                compact
                allowClear
                alignRight={compact}
                ariaLabel="Target filter to date"
                placeholder="DD-MM-YYYY"
                value={filters.customTo}
                min={filters.customFrom || undefined}
                onChange={(nextIso) => onChange({ ...filters, customTo: nextIso })}
                testId="target-filter-to"
              />
            </div>
          </div>
        )}

        {showStaffFilter && staffOptions.length > 0 && (
          <select
            aria-label="Filter targets by staff"
            value={filters.staffId}
            onChange={(e) => onChange({ ...filters, staffId: e.target.value })}
            style={{
              padding: compact ? '6px 9px' : '7px 10px',
              borderRadius: '9px',
              border: '1px solid #DFDBD4',
              background: '#FFFFFF',
              fontSize: compact ? '12px' : '12.5px',
              fontWeight: 600,
              color: '#2B241D',
              cursor: 'pointer',
            }}
          >
            <option value="ALL">All Staff</option>
            {staffOptions.map((s) => (
              <option key={s.id} value={s.id}>
                {s.label}
              </option>
            ))}
          </select>
        )}

        {projectOptions.length > 0 && (
          <select
            aria-label="Filter targets by project"
            value={filters.projectId}
            onChange={(e) => onChange({ ...filters, projectId: e.target.value })}
            style={{
              padding: compact ? '6px 9px' : '7px 10px',
              borderRadius: '9px',
              border: '1px solid #DFDBD4',
              background: '#FFFFFF',
              fontSize: compact ? '12px' : '12.5px',
              fontWeight: 600,
              color: '#2B241D',
              cursor: 'pointer',
              maxWidth: compact ? '160px' : '210px',
            }}
          >
            <option value="ALL">All Projects</option>
            {projectOptions.map((p) => (
              <option key={p.id} value={p.id}>
                {p.label}
              </option>
            ))}
          </select>
        )}

        <select
          aria-label="Sort targets by due date"
          value={filters.sortOrder}
          onChange={(e) => onChange({ ...filters, sortOrder: e.target.value as TargetSortOrder })}
          style={{
            padding: compact ? '6px 9px' : '7px 10px',
            borderRadius: '9px',
            border: '1px solid #DFDBD4',
            background: '#FFFFFF',
            fontSize: compact ? '12px' : '12.5px',
            fontWeight: 600,
            color: '#2B241D',
            cursor: 'pointer',
          }}
        >
          <option value="DUE_ASC">Due: Nearest First</option>
          <option value="DUE_DESC">Due: Latest First</option>
        </select>

        {active && (
          <button
            type="button"
            onClick={() => onChange({ ...DEFAULT_TARGET_FILTERS })}
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: '4px',
              padding: compact ? '6px 9px' : '7px 10px',
              borderRadius: '9px',
              border: '1px solid #E5D6D2',
              background: '#FFF7F5',
              color: '#9B2C2C',
              fontSize: compact ? '11.5px' : '12px',
              fontWeight: 700,
              cursor: 'pointer',
            }}
          >
            <RotateCcw size={12} /> Reset
          </button>
        )}

        <span
          style={{
            marginLeft: 'auto',
            display: 'inline-flex',
            alignItems: 'center',
            gap: '4px',
            fontSize: compact ? '11px' : '12px',
            fontWeight: 700,
            color: '#6E675F',
          }}
        >
          <Filter size={11} /> {totalCount} {totalCount === 1 ? 'target' : 'targets'}
        </span>
      </div>

      {rangeError && (
        <div
          role="alert"
          style={{
            fontSize: '12px',
            fontWeight: 600,
            color: '#B42318',
            background: '#FEF3F2',
            border: '1px solid #FECACA',
            borderRadius: '8px',
            padding: '6px 10px',
          }}
        >
          {rangeError}
        </div>
      )}
    </div>
  );
};
