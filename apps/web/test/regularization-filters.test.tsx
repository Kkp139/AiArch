import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import React, { useState } from 'react';
import {
  DEFAULT_REGULARIZATION_FILTERS,
  RegularizationFilterState,
  computePeriodBounds,
  filterRegularizationItems,
} from '../src/utils/dateFilters';
import { RegularizationFilterBar } from '../src/components/shared/RegularizationFilterBar';

const SAMPLE_ITEMS = [
  { id: '1', userId: 'u1', staffName: 'Rahul Shah', date: '2026-12-09', status: 'PENDING' },
  { id: '2', userId: 'u1', staffName: 'Rahul Shah', date: '2026-11-20', status: 'APPROVED' },
  { id: '3', userId: 'u2', staffName: 'Priya Patel', date: '2026-12-05', status: 'APPROVED' },
  { id: '4', userId: 'u2', staffName: 'Priya Patel', date: '2025-08-15', status: 'REJECTED' },
];

describe('Regularization & Leave Filters (Positive / Negative / Edge Cases)', () => {
  it('Positive: computes accurate IST bounds for LAST_7, LAST_30, THIS_MONTH, THIS_YEAR', () => {
    expect(computePeriodBounds('LAST_7', '', '', '2026-12-10')).toEqual({
      from: '2026-12-04',
      to: '2026-12-10',
    });
    expect(computePeriodBounds('LAST_30', '', '', '2026-12-10')).toEqual({
      from: '2026-11-11',
      to: '2026-12-10',
    });
    expect(computePeriodBounds('THIS_MONTH', '', '', '2026-12-10')).toEqual({
      from: '2026-12-01',
      to: '2026-12-31',
    });
    expect(computePeriodBounds('THIS_YEAR', '', '', '2026-12-10')).toEqual({
      from: '2026-01-01',
      to: '2026-12-31',
    });
  });

  it('Negative Edge: rejects Custom Range when From date is after To date', () => {
    const res = filterRegularizationItems(
      SAMPLE_ITEMS,
      { ...DEFAULT_REGULARIZATION_FILTERS, period: 'CUSTOM', customFrom: '2026-12-15', customTo: '2026-12-01' },
      '2026-12-10'
    );
    expect(res.rangeError).toBe('From date cannot be after To date.');
    expect(res.filtered).toEqual([]);
  });

  it('Positive: combines Staff, Date Period, and Status filters accurately', () => {
    const res = filterRegularizationItems(
      SAMPLE_ITEMS,
      { staffId: 'u1', period: 'THIS_YEAR', customFrom: '', customTo: '', status: 'APPROVED' },
      '2026-12-10'
    );
    expect(res.filtered.map((i) => i.id)).toEqual(['2']);
  });

  it('Interactive UI: Staff, Period, Custom Range, Status, and Reset work together', () => {
    const Harness = () => {
      const [filters, setFilters] = useState<RegularizationFilterState>(DEFAULT_REGULARIZATION_FILTERS);
      const { filtered, rangeError } = filterRegularizationItems(SAMPLE_ITEMS, filters, '2026-12-10');
      return (
        <div>
          <RegularizationFilterBar
            filters={filters}
            onChange={setFilters}
            staffOptions={[
              { id: 'u1', name: 'Rahul Shah' },
              { id: 'u2', name: 'Priya Patel' },
            ]}
            totalCount={filtered.length}
            approvedCount={filtered.filter((r) => r.status === 'APPROVED').length}
            pendingCount={filtered.filter((r) => r.status === 'PENDING').length}
            rangeError={rangeError}
          />
          <div data-testid="count">{filtered.length}</div>
        </div>
      );
    };

    render(<Harness />);
    expect(screen.getByTestId('count').textContent).toBe('4');

    // Filter by Staff u1 -> 2 items
    fireEvent.change(screen.getByLabelText('Filter by staff member'), { target: { value: 'u1' } });
    expect(screen.getByTestId('count').textContent).toBe('2');

    // Filter by Last 7 Days -> 1 item (2026-12-09)
    fireEvent.change(screen.getByLabelText('Filter by date period'), { target: { value: 'LAST_7' } });
    expect(screen.getByTestId('count').textContent).toBe('1');

    // Switch to Custom Range and verify To picker disables dates earlier than From (prevents From > To)
    fireEvent.change(screen.getByLabelText('Filter by date period'), { target: { value: 'CUSTOM' } });
    fireEvent.click(screen.getByLabelText('Custom range from date'));
    fireEvent.click(screen.getByRole('button', { name: '20' }));
    fireEvent.click(screen.getByLabelText('Custom range to date'));
    const disabledBeforeFrom = screen.getByRole('button', { name: '10' });
    expect(disabledBeforeFrom).toBeDisabled();
    fireEvent.click(disabledBeforeFrom);
    expect(screen.getByTestId('count').textContent).toBe('0');

    // Reset clears all filters back to 4
    fireEvent.click(screen.getByRole('button', { name: /Reset/i }));
    expect(screen.getByTestId('count').textContent).toBe('4');
  });
});
