import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Check, ChevronDown, Search, X } from 'lucide-react';

export interface MultiSelectOption {
  value: string;
  label: string;
  subLabel?: string;
}

export interface MultiSelectDropdownProps {
  options: MultiSelectOption[];
  selectedValues: string[];
  onChange: (nextValues: string[]) => void;
  placeholder?: string;
  searchPlaceholder?: string;
  emptyText?: string;
  testId?: string;
  id?: string;
  compact?: boolean;
}

export const MultiSelectDropdown: React.FC<MultiSelectDropdownProps> = ({
  options,
  selectedValues,
  onChange,
  placeholder = 'Select options...',
  searchPlaceholder = 'Search...',
  emptyText = 'No options available.',
  testId,
  id,
  compact = false,
}) => {
  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState('');
  const containerRef = useRef<HTMLDivElement | null>(null);
  const popoverRef = useRef<HTMLDivElement | null>(null);
  const searchInputRef = useRef<HTMLInputElement | null>(null);
  const [coords, setCoords] = useState<{ top: number; left: number; width: number }>({
    top: 0,
    left: 0,
    width: 280,
  });

  const updatePosition = () => {
    if (!containerRef.current || typeof window === 'undefined') return;
    const rect = containerRef.current.getBoundingClientRect();
    const width = Math.max(rect.width, 240);
    const maxHeight = 290;
    const spaceBelow = window.innerHeight - rect.bottom - 8;
    const openUp = spaceBelow < 220 && rect.top > spaceBelow;
    const top = openUp ? Math.max(8, rect.top - maxHeight - 4) : rect.bottom + 4;
    const left = Math.max(8, Math.min(rect.left, window.innerWidth - width - 8));
    setCoords({ top, left, width });
  };

  const useIsoLayoutEffect = typeof window !== 'undefined' ? useLayoutEffect : useEffect;
  useIsoLayoutEffect(() => {
    if (!open) return;
    updatePosition();
  }, [open]);

  useEffect(() => {
    if (!open) {
      setSearch('');
      return;
    }
    const focusTimer = window.setTimeout(() => {
      searchInputRef.current?.focus();
    }, 10);

    const handleOutside = (e: MouseEvent | TouchEvent) => {
      const target = e.target as Node;
      if (
        containerRef.current &&
        !containerRef.current.contains(target) &&
        (!popoverRef.current || !popoverRef.current.contains(target))
      ) {
        setOpen(false);
      }
    };
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    const handleScrollOrResize = () => updatePosition();

    document.addEventListener('mousedown', handleOutside);
    document.addEventListener('touchstart', handleOutside);
    document.addEventListener('keydown', handleKey);
    window.addEventListener('scroll', handleScrollOrResize, true);
    window.addEventListener('resize', handleScrollOrResize);
    return () => {
      window.clearTimeout(focusTimer);
      document.removeEventListener('mousedown', handleOutside);
      document.removeEventListener('touchstart', handleOutside);
      document.removeEventListener('keydown', handleKey);
      window.removeEventListener('scroll', handleScrollOrResize, true);
      window.removeEventListener('resize', handleScrollOrResize);
    };
  }, [open]);

  const filteredOptions = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return options;
    return options.filter(
      (o) =>
        o.label.toLowerCase().includes(q) ||
        (o.subLabel && o.subLabel.toLowerCase().includes(q))
    );
  }, [options, search]);

  const selectedLabels = options
    .filter((o) => selectedValues.includes(o.value))
    .map((o) => o.label);

  const summaryText =
    selectedLabels.length === 0
      ? placeholder
      : selectedLabels.length <= 2
        ? selectedLabels.join(', ')
        : `${selectedLabels.slice(0, 2).join(', ')} +${selectedLabels.length - 2} more`;

  const toggleValue = (val: string) => {
    if (selectedValues.includes(val)) {
      onChange(selectedValues.filter((v) => v !== val));
    } else {
      onChange([...selectedValues, val]);
    }
  };

  const popoverNode = open ? (
    <div
      ref={popoverRef}
      style={{
        position: 'fixed',
        top: `${coords.top}px`,
        left: `${coords.left}px`,
        width: `${coords.width}px`,
        zIndex: 9999,
        background: '#FFFFFF',
        border: '1px solid #D5CEC4',
        borderRadius: '12px',
        boxShadow: '0 12px 30px rgba(12, 12, 13, 0.18)',
        overflow: 'hidden',
        display: 'flex',
        flexDirection: 'column',
      }}
    >
      {options.length > 4 && (
        <div
          style={{
            padding: '8px',
            borderBottom: '1px solid #F0ECE6',
            display: 'flex',
            alignItems: 'center',
            gap: '6px',
            background: '#FAF8F5',
          }}
        >
          <Search size={14} style={{ color: '#8A8175', flexShrink: 0 }} />
          <input
            ref={searchInputRef}
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder={searchPlaceholder}
            style={{
              border: 'none',
              outline: 'none',
              background: 'transparent',
              fontSize: '12.5px',
              color: '#1D1D1F',
              width: '100%',
            }}
          />
          {search && (
            <button
              type="button"
              onClick={() => setSearch('')}
              aria-label="Clear search"
              style={{
                border: 'none',
                background: 'transparent',
                color: '#8A8175',
                cursor: 'pointer',
                padding: '2px',
                display: 'flex',
              }}
            >
              <X size={13} />
            </button>
          )}
        </div>
      )}

      {selectedValues.length > 0 && (
        <div
          style={{
            padding: '5px 10px',
            borderBottom: '1px solid #F3F0EA',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            fontSize: '11px',
            color: '#686869',
            background: '#FFFFFF',
          }}
        >
          <span>{selectedValues.length} selected</span>
          <button
            type="button"
            onClick={() => onChange([])}
            style={{
              border: 'none',
              background: 'transparent',
              color: '#B42318',
              fontWeight: 700,
              fontSize: '11px',
              cursor: 'pointer',
              padding: 0,
            }}
          >
            Clear all
          </button>
        </div>
      )}

      <div style={{ maxHeight: '220px', overflowY: 'auto' }}>
        {filteredOptions.length === 0 ? (
          <div style={{ padding: '14px', fontSize: '12.5px', color: '#8E8E93', textAlign: 'center' }}>
            {options.length === 0 ? emptyText : 'No matching results.'}
          </div>
        ) : (
          filteredOptions.map((opt) => {
            const isSelected = selectedValues.includes(opt.value);
            return (
              <button
                key={opt.value}
                type="button"
                onClick={() => toggleValue(opt.value)}
                style={{
                  width: '100%',
                  padding: '9px 12px',
                  border: 'none',
                  borderBottom: '1px solid #F5F2EC',
                  background: isSelected ? '#FAF6F0' : '#FFFFFF',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: '10px',
                  cursor: 'pointer',
                  textAlign: 'left',
                }}
              >
                <div style={{ minWidth: 0, flex: 1 }}>
                  <div
                    style={{
                      fontSize: '13px',
                      fontWeight: isSelected ? 700 : 500,
                      color: '#1D1D1F',
                      overflow: 'hidden',
                      textOverflow: 'ellipsis',
                      whiteSpace: 'nowrap',
                    }}
                  >
                    {opt.label}
                  </div>
                  {opt.subLabel && (
                    <div style={{ fontSize: '11px', color: '#686869', marginTop: '1px' }}>{opt.subLabel}</div>
                  )}
                </div>
                <span
                  style={{
                    width: '18px',
                    height: '18px',
                    borderRadius: '5px',
                    border: isSelected ? 'none' : '1.5px solid #C7C1B8',
                    background: isSelected ? '#BF935A' : '#FFFFFF',
                    color: '#FFFFFF',
                    display: 'inline-flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    flexShrink: 0,
                  }}
                >
                  {isSelected && <Check size={12} strokeWidth={3} />}
                </span>
              </button>
            );
          })
        )}
      </div>
    </div>
  ) : null;

  return (
    <div ref={containerRef} style={{ position: 'relative', width: '100%', minWidth: 0, maxWidth: '100%', boxSizing: 'border-box' }}>
      <button
        id={id}
        type="button"
        data-testid={testId}
        aria-expanded={open}
        onClick={() => setOpen((prev) => !prev)}
        style={{
          width: '100%',
          minHeight: compact ? '36px' : '42px',
          padding: compact ? '6px 10px' : '9px 12px',
          borderRadius: compact ? '8px' : '10px',
          border: open ? '1.5px solid #BF935A' : '1.5px solid #D5CEC4',
          background: '#FFFFFF',
          color: selectedLabels.length === 0 ? '#686869' : '#1D1D1F',
          fontSize: compact ? '12.5px' : '13.5px',
          fontWeight: selectedLabels.length === 0 ? 500 : 600,
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: '8px',
          cursor: 'pointer',
          textAlign: 'left',
          boxSizing: 'border-box',
        }}
      >
        <span
          style={{
            overflow: 'hidden',
            textOverflow: 'ellipsis',
            whiteSpace: 'nowrap',
            flex: 1,
          }}
        >
          {summaryText}
        </span>
        <ChevronDown
          size={16}
          style={{
            color: '#686869',
            flexShrink: 0,
            transform: open ? 'rotate(180deg)' : 'rotate(0deg)',
            transition: 'transform 0.15s ease',
          }}
        />
      </button>

      {popoverNode && (typeof document !== 'undefined' ? createPortal(popoverNode, document.body) : popoverNode)}
    </div>
  );
};
