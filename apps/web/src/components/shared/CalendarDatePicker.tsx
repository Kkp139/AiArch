import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Calendar, ChevronLeft, ChevronRight } from 'lucide-react';

export interface CalendarDatePickerProps {
  id?: string;
  value: string; // YYYY-MM-DD
  min?: string; // YYYY-MM-DD
  max?: string; // YYYY-MM-DD
  onChange: (nextIsoDate: string) => void;
  testId?: string;
}

function parseIsoParts(iso: string): { year: number; month: number; day: number } | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
  if (!m) return null;
  return { year: Number(m[1]), month: Number(m[2]) - 1, day: Number(m[3]) };
}

function toIso(year: number, month: number, day: number): string {
  return `${year}-${String(month + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

export const CalendarDatePicker: React.FC<CalendarDatePickerProps> = ({
  id,
  value,
  min,
  max,
  onChange,
  testId,
}) => {
  const [open, setOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement | null>(null);

  const activeParts = useMemo(() => {
    const parsed = parseIsoParts(value) || parseIsoParts(min || '');
    if (parsed) return parsed;
    const now = new Date();
    return { year: now.getFullYear(), month: now.getMonth(), day: now.getDate() };
  }, [value, min]);

  const [viewYear, setViewYear] = useState(activeParts.year);
  const [viewMonth, setViewMonth] = useState(activeParts.month);

  useEffect(() => {
    setViewYear(activeParts.year);
    setViewMonth(activeParts.month);
  }, [activeParts.year, activeParts.month]);

  useEffect(() => {
    if (!open) return;
    const handleOutside = (e: MouseEvent | TouchEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    document.addEventListener('mousedown', handleOutside);
    document.addEventListener('touchstart', handleOutside);
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      document.removeEventListener('touchstart', handleOutside);
    };
  }, [open]);

  const displayLabel = useMemo(() => {
    const p = parseIsoParts(value);
    if (!p) return 'Select date';
    const d = new Date(p.year, p.month, p.day);
    return d.toLocaleDateString('en-GB', {
      weekday: 'short',
      day: '2-digit',
      month: 'short',
      year: 'numeric',
    });
  }, [value]);

  const monthLabel = useMemo(() => {
    const d = new Date(viewYear, viewMonth, 1);
    return d.toLocaleDateString('en-GB', { month: 'long', year: 'numeric' });
  }, [viewYear, viewMonth]);

  const calendarCells = useMemo(() => {
    const firstDay = new Date(viewYear, viewMonth, 1);
    const startWeekday = (firstDay.getDay() + 6) % 7; // Mon=0 ... Sun=6
    const daysInMonth = new Date(viewYear, viewMonth + 1, 0).getDate();
    const cells: Array<{ iso: string; day: number } | null> = [];
    for (let i = 0; i < startWeekday; i += 1) cells.push(null);
    for (let d = 1; d <= daysInMonth; d += 1) {
      cells.push({ iso: toIso(viewYear, viewMonth, d), day: d });
    }
    return cells;
  }, [viewYear, viewMonth]);

  const minParts = min ? parseIsoParts(min) : null;
  const maxParts = max ? parseIsoParts(max) : null;

  const canGoPrevMonth =
    !minParts || viewYear > minParts.year || (viewYear === minParts.year && viewMonth > minParts.month);
  const canGoNextMonth =
    !maxParts || viewYear < maxParts.year || (viewYear === maxParts.year && viewMonth < maxParts.month);

  const shiftMonth = (delta: number) => {
    const next = new Date(viewYear, viewMonth + delta, 1);
    setViewYear(next.getFullYear());
    setViewMonth(next.getMonth());
  };

  return (
    <div ref={containerRef} style={{ position: 'relative', width: '100%' }}>
      <button
        id={id}
        type="button"
        data-testid={testId}
        aria-expanded={open}
        onClick={() => setOpen((prev) => !prev)}
        style={{
          width: '100%',
          minHeight: '42px',
          padding: '9px 12px',
          borderRadius: '10px',
          border: open ? '1.5px solid #BF935A' : '1.5px solid #D5CEC4',
          background: '#FFFFFF',
          color: '#1D1D1F',
          fontSize: '13.5px',
          fontWeight: 600,
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: '8px',
          cursor: 'pointer',
          textAlign: 'left',
          boxSizing: 'border-box',
        }}
      >
        <span>{displayLabel}</span>
        <Calendar size={16} style={{ color: '#686869', flexShrink: 0 }} />
      </button>

      {open && (
        <div
          role="dialog"
          aria-label="Calendar date picker"
          style={{
            position: 'absolute',
            top: 'calc(100% + 4px)',
            left: 0,
            zIndex: 90,
            width: '280px',
            maxWidth: 'calc(100vw - 32px)',
            background: '#FFFFFF',
            border: '1px solid #D5CEC4',
            borderRadius: '14px',
            boxShadow: '0 12px 30px rgba(12, 12, 13, 0.16)',
            padding: '12px',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '10px' }}>
            <button
              type="button"
              disabled={!canGoPrevMonth}
              onClick={() => canGoPrevMonth && shiftMonth(-1)}
              aria-label="Previous month"
              style={{
                width: '28px',
                height: '28px',
                borderRadius: '8px',
                border: '1px solid #E5E7EB',
                background: '#FFFFFF',
                color: canGoPrevMonth ? '#1D1D1F' : '#C7C7CC',
                cursor: canGoPrevMonth ? 'pointer' : 'not-allowed',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
              }}
            >
              <ChevronLeft size={15} />
            </button>
            <span style={{ fontSize: '13px', fontWeight: 700, color: '#1D1D1F' }}>{monthLabel}</span>
            <button
              type="button"
              disabled={!canGoNextMonth}
              onClick={() => canGoNextMonth && shiftMonth(1)}
              aria-label="Next month"
              style={{
                width: '28px',
                height: '28px',
                borderRadius: '8px',
                border: '1px solid #E5E7EB',
                background: '#FFFFFF',
                color: canGoNextMonth ? '#1D1D1F' : '#C7C7CC',
                cursor: canGoNextMonth ? 'pointer' : 'not-allowed',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
              }}
            >
              <ChevronRight size={15} />
            </button>
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(7, 1fr)', gap: '4px', marginBottom: '4px', textAlign: 'center' }}>
            {['Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa', 'Su'].map((d) => (
              <div key={d} style={{ fontSize: '11px', fontWeight: 700, color: '#8E8E93', padding: '2px 0' }}>
                {d}
              </div>
            ))}
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(7, 1fr)', gap: '4px' }}>
            {calendarCells.map((cell, idx) => {
              if (!cell) {
                return <div key={`empty-${idx}`} />;
              }
              const isDisabled = Boolean((min && cell.iso < min) || (max && cell.iso > max));
              const isSelected = cell.iso === value;
              return (
                <button
                  key={cell.iso}
                  type="button"
                  disabled={isDisabled}
                  onClick={() => {
                    if (isDisabled) return;
                    onChange(cell.iso);
                    setOpen(false);
                  }}
                  style={{
                    height: '32px',
                    borderRadius: '8px',
                    border: isSelected ? 'none' : '1px solid transparent',
                    background: isSelected ? '#BF935A' : isDisabled ? '#F5F5F7' : '#FFFFFF',
                    color: isSelected ? '#FFFFFF' : isDisabled ? '#C7C7CC' : '#1D1D1F',
                    fontSize: '12.5px',
                    fontWeight: isSelected ? 700 : 600,
                    cursor: isDisabled ? 'not-allowed' : 'pointer',
                    textDecoration: isDisabled ? 'line-through' : 'none',
                  }}
                >
                  {cell.day}
                </button>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
};
