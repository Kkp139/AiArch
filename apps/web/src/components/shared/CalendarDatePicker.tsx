import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Calendar, ChevronLeft, ChevronRight, X } from 'lucide-react';
import { getTodayIstYmd } from '../../utils/dateFormat';

export interface CalendarDatePickerProps {
  id?: string;
  value: string; // YYYY-MM-DD
  min?: string; // YYYY-MM-DD
  max?: string; // YYYY-MM-DD
  onChange: (nextIsoDate: string) => void;
  testId?: string;
  placeholder?: string;
  allowClear?: boolean;
  compact?: boolean;
  disabled?: boolean;
  ariaLabel?: string;
  alignRight?: boolean;
  className?: string;
  buttonStyle?: React.CSSProperties;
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
  placeholder = 'DD-MM-YYYY',
  allowClear = false,
  compact = false,
  disabled = false,
  ariaLabel,
  alignRight = false,
  className,
  buttonStyle,
}) => {
  const [open, setOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const popoverRef = useRef<HTMLDivElement | null>(null);
  const [popoverPos, setPopoverPos] = useState<{ top: number; left: number; width: number }>({
    top: 0,
    left: 0,
    width: 280,
  });

  const activeParts = useMemo(() => {
    const parsed = parseIsoParts(value);
    if (parsed) return parsed;
    let targetIso = getTodayIstYmd();
    if (min && parseIsoParts(min) && targetIso < min) {
      targetIso = min;
    }
    if (max && parseIsoParts(max) && targetIso > max) {
      targetIso = max;
    }
    const clamped = parseIsoParts(targetIso);
    if (clamped) return clamped;
    const now = new Date();
    return { year: now.getFullYear(), month: now.getMonth(), day: now.getDate() };
  }, [value, min, max]);

  const [viewYear, setViewYear] = useState(activeParts.year);
  const [viewMonth, setViewMonth] = useState(activeParts.month);

  useEffect(() => {
    if (open) {
      setViewYear(activeParts.year);
      setViewMonth(activeParts.month);
    }
  }, [open, activeParts.year, activeParts.month]);

  const updatePopoverPosition = useCallback(() => {
    if (!containerRef.current) return;
    const rect = containerRef.current.getBoundingClientRect();
    const viewportWidth = typeof window !== 'undefined' ? window.innerWidth : 1024;
    const viewportHeight = typeof window !== 'undefined' ? window.innerHeight : 768;
    const popoverWidth = Math.min(280, Math.max(220, viewportWidth - 32));
    const estimatedHeight = popoverRef.current?.offsetHeight || 310;
    const gap = 4;

    let left = alignRight ? rect.right - popoverWidth : rect.left;
    left = Math.max(16, Math.min(left, viewportWidth - popoverWidth - 16));

    const spaceBelow = viewportHeight - rect.bottom - gap;
    const spaceAbove = rect.top - gap;
    const openAbove = spaceBelow < estimatedHeight && spaceAbove > spaceBelow;

    const top = openAbove
      ? Math.max(8, rect.top - gap - estimatedHeight)
      : Math.min(Math.max(8, rect.bottom + gap), Math.max(8, viewportHeight - estimatedHeight - 8));

    setPopoverPos({ top, left, width: popoverWidth });
  }, [alignRight]);

  const useIsoLayoutEffect = typeof window !== 'undefined' ? useLayoutEffect : useEffect;

  useIsoLayoutEffect(() => {
    if (!open) return;
    updatePopoverPosition();
  }, [open, updatePopoverPosition, viewYear, viewMonth]);

  useEffect(() => {
    if (!open) return;
    const handleOutside = (e: MouseEvent | TouchEvent) => {
      const target = e.target as Node;
      const inContainer = containerRef.current?.contains(target);
      const inPopover = popoverRef.current?.contains(target);
      if (!inContainer && !inPopover) {
        setOpen(false);
      }
    };
    const handleReposition = () => {
      updatePopoverPosition();
    };
    document.addEventListener('mousedown', handleOutside);
    document.addEventListener('touchstart', handleOutside);
    window.addEventListener('scroll', handleReposition, true);
    window.addEventListener('resize', handleReposition);
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      document.removeEventListener('touchstart', handleOutside);
      window.removeEventListener('scroll', handleReposition, true);
      window.removeEventListener('resize', handleReposition);
    };
  }, [open, updatePopoverPosition]);

  const displayLabel = useMemo(() => {
    const p = parseIsoParts(value);
    if (!p) return placeholder;
    return `${String(p.day).padStart(2, '0')}-${String(p.month + 1).padStart(2, '0')}-${p.year}`;
  }, [value, placeholder]);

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

  const hasValue = Boolean(parseIsoParts(value));

  const popoverDialog = open ? (
    <div
      ref={popoverRef}
      role="dialog"
      aria-label="Calendar date picker"
      style={{
        position: 'fixed',
        top: `${popoverPos.top}px`,
        left: `${popoverPos.left}px`,
        zIndex: 9999,
        width: `${popoverPos.width}px`,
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
  ) : null;

  return (
    <div ref={containerRef} className={className} style={{ position: 'relative', width: '100%', minWidth: 0, maxWidth: '100%', boxSizing: 'border-box' }}>
      <div style={{ position: 'relative', display: 'flex', alignItems: 'center', width: '100%' }}>
        <button
          id={id}
          type="button"
          data-testid={testId}
          aria-label={ariaLabel}
          aria-expanded={open}
          disabled={disabled}
          onClick={() => !disabled && setOpen((prev) => !prev)}
          style={{
            width: '100%',
            minHeight: compact ? '36px' : '42px',
            padding: compact ? (allowClear && hasValue ? '6px 32px 6px 10px' : '6px 10px') : (allowClear && hasValue ? '9px 34px 9px 12px' : '9px 12px'),
            borderRadius: compact ? '8px' : '10px',
            border: open ? '1.5px solid #BF935A' : '1.5px solid #D5CEC4',
            background: disabled ? '#F5F5F7' : '#FFFFFF',
            color: hasValue ? '#1D1D1F' : '#8E8E93',
            fontSize: compact ? '12.5px' : '13.5px',
            fontWeight: 600,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: '8px',
            cursor: disabled ? 'not-allowed' : 'pointer',
            textAlign: 'left',
            boxSizing: 'border-box',
            fontVariantNumeric: 'tabular-nums',
            ...buttonStyle,
          }}
        >
          <span style={{ whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{displayLabel}</span>
          {!(allowClear && hasValue) && <Calendar size={compact ? 14 : 16} style={{ color: '#686869', flexShrink: 0 }} />}
        </button>
        {allowClear && hasValue && !disabled && (
          <button
            type="button"
            aria-label="Clear date"
            onClick={(e) => {
              e.stopPropagation();
              onChange('');
              setOpen(false);
            }}
            style={{
              position: 'absolute',
              right: '8px',
              top: '50%',
              transform: 'translateY(-50%)',
              width: '20px',
              height: '20px',
              borderRadius: '999px',
              border: 'none',
              background: '#F3F0EB',
              color: '#686869',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              cursor: 'pointer',
              padding: 0,
            }}
          >
            <X size={12} />
          </button>
        )}
      </div>

      {popoverDialog && (typeof document !== 'undefined' ? createPortal(popoverDialog, document.body) : popoverDialog)}
    </div>
  );
};
