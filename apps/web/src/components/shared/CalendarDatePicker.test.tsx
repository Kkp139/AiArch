// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { CalendarDatePicker } from './CalendarDatePicker';

describe('CalendarDatePicker (DD-MM-YYYY display, YYYY-MM-DD value)', () => {
  it('displays DD-MM-YYYY for an ISO YYYY-MM-DD value and emits YYYY-MM-DD on selection', () => {
    const handleChange = vi.fn();
    render(
      <CalendarDatePicker
        value="2026-12-14"
        onChange={handleChange}
        testId="picker"
      />
    );

    const trigger = screen.getByTestId('picker');
    expect(trigger).toHaveTextContent('14-12-2026');

    fireEvent.click(trigger);
    fireEvent.click(screen.getByRole('button', { name: '15' }));
    expect(handleChange).toHaveBeenCalledWith('2026-12-15');
  });

  it('shows DD-MM-YYYY placeholder when empty and supports allowClear', () => {
    const handleChange = vi.fn();
    const { rerender } = render(
      <CalendarDatePicker
        value=""
        allowClear
        onChange={handleChange}
        testId="picker-clear"
      />
    );

    expect(screen.getByTestId('picker-clear')).toHaveTextContent('DD-MM-YYYY');

    rerender(
      <CalendarDatePicker
        value="2026-12-14"
        allowClear
        onChange={handleChange}
        testId="picker-clear"
      />
    );

    const clearBtn = screen.getByRole('button', { name: 'Clear date' });
    fireEvent.click(clearBtn);
    expect(handleChange).toHaveBeenCalledWith('');
  });

  it('enforces min and max bounds by disabling out-of-range dates', () => {
    const handleChange = vi.fn();
    render(
      <CalendarDatePicker
        value="2026-12-14"
        min="2026-12-10"
        max="2026-12-20"
        onChange={handleChange}
        testId="picker-bounds"
      />
    );

    fireEvent.click(screen.getByTestId('picker-bounds'));
    const outOfRangeBefore = screen.getByRole('button', { name: '9' });
    const outOfRangeAfter = screen.getByRole('button', { name: '21' });
    expect(outOfRangeBefore).toBeDisabled();
    expect(outOfRangeAfter).toBeDisabled();

    fireEvent.click(outOfRangeBefore);
    fireEvent.click(outOfRangeAfter);
    expect(handleChange).not.toHaveBeenCalled();
  });
});
