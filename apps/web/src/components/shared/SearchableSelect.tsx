import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Check, ChevronDown, Search, X } from 'lucide-react';

export interface SearchableSelectOption {
  value: string;
  label: string;
  subLabel?: string;
}

export interface SearchableSelectProps {
  options: SearchableSelectOption[];
  value: string;
  onChange: (nextValue: string) => void;
  placeholder?: string;
  searchPlaceholder?: string;
  emptyText?: string;
  testId?: string;
  id?: string;
  ariaLabel?: string;
  compact?: boolean;
  disabled?: boolean;
  buttonStyle?: React.CSSProperties;
}

export const SearchableSelect: React.FC<SearchableSelectProps> = ({
  options,
  value,
  onChange,
  placeholder = 'Select...',
  searchPlaceholder = 'Search project...',
  emptyText = 'No options available.',
  testId,
  id,
  ariaLabel,
  compact = false,
  disabled = false,
  buttonStyle,
}) => {
  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState('');
  const containerRef = useRef<HTMLDivElement | null>(null);
  const popoverRef = useRef<HTMLDivElement | null>(null);
  const searchInputRef = useRef<HTMLInputElement | null>(null);
  const [coords, setCoords] = useState<{ top: number; left: number; width: number }>({
    top: 0,
    left: 0,
    width: 240,
  });

  const updatePosition = () => {
    if (!containerRef.current || typeof window === 'undefined') return;
    const rect = containerRef.current.getBoundingClientRect();
    const width = Math.max(rect.width, 230);
    const maxHeight = 280;
    const spaceBelow = window.innerHeight - rect.bottom - 8;
    const openUp = spaceBelow < 210 && rect.top > spaceBelow;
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

  const selectedOption = options.find((o) => o.value === value);

  const popoverNode = open ? (
    <div
      ref={popoverRef}
      role="listbox"
      aria-label={ariaLabel || placeholder}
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

      <div style={{ maxHeight: '220px', overflowY: 'auto' }}>
        {filteredOptions.length === 0 ? (
          <div style={{ padding: '14px', fontSize: '12.5px', color: '#8E8E93', textAlign: 'center' }}>
            {options.length === 0 ? emptyText : 'No matching results.'}
          </div>
        ) : (
          filteredOptions.map((opt) => {
            const isSelected = opt.value === value;
            return (
              <button
                key={opt.value}
                type="button"
                role="option"
                aria-selected={isSelected}
                onClick={() => {
                  onChange(opt.value);
                  setOpen(false);
                }}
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
                {isSelected && <Check size={14} style={{ color: '#BF935A', flexShrink: 0 }} />}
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
        aria-label={ariaLabel}
        aria-expanded={open}
        disabled={disabled}
        onClick={() => !disabled && setOpen((prev) => !prev)}
        style={{
          width: '100%',
          minHeight: compact ? '36px' : '42px',
          padding: compact ? '6px 10px' : '9px 12px',
          borderRadius: compact ? '8px' : '10px',
          border: open ? '1.5px solid #BF935A' : '1.5px solid #D5CEC4',
          background: disabled ? '#F5F5F7' : '#FFFFFF',
          color: selectedOption ? '#1D1D1F' : '#686869',
          fontSize: compact ? '12.5px' : '13.5px',
          fontWeight: selectedOption ? 600 : 500,
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: '8px',
          cursor: disabled ? 'not-allowed' : 'pointer',
          textAlign: 'left',
          boxSizing: 'border-box',
          ...buttonStyle,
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
          {selectedOption ? selectedOption.label : placeholder}
        </span>
        <ChevronDown
          size={15}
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
