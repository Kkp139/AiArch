import React, { useState, useMemo, useRef, useEffect } from 'react';
import { Search, Check, ChevronDown } from 'lucide-react';
import { DRAWING_FOLDER_CATALOG, DrawingFolderOption } from '../../utils/drawingNaming';

export interface DrawingCategoryPickerProps {
  value: string; // folder id e.g. '01_SITE_DRGS'
  onChange: (folder: DrawingFolderOption) => void;
}

type SegmentType = 'CONCEPT' | 'CONSTRUCTION' | 'OTHER';

export const DrawingCategoryPicker: React.FC<DrawingCategoryPickerProps> = ({ value, onChange }) => {
  const selectedFolder =
    DRAWING_FOLDER_CATALOG.find((f) => f.id === value) || DRAWING_FOLDER_CATALOG[0];

  const [isOpen, setIsOpen] = useState(false);
  const [segment, setSegment] = useState<SegmentType>(selectedFolder.phase);
  const [search, setSearch] = useState('');
  const containerRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    setSegment(selectedFolder.phase);
  }, [selectedFolder.phase]);

  useEffect(() => {
    if (!isOpen) return;
    const handleOutside = (e: MouseEvent | TouchEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setIsOpen(false);
      }
    };
    document.addEventListener('mousedown', handleOutside);
    document.addEventListener('touchstart', handleOutside);
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      document.removeEventListener('touchstart', handleOutside);
    };
  }, [isOpen]);

  const filteredFolders = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (q) {
      return DRAWING_FOLDER_CATALOG.filter(
        (f) =>
          f.name.toLowerCase().includes(q) ||
          f.code.includes(q) ||
          f.token.toLowerCase().includes(q)
      );
    }
    return DRAWING_FOLDER_CATALOG.filter((f) => f.phase === segment);
  }, [segment, search]);

  return (
    <div ref={containerRef} data-testid="drawing-category-picker" style={{ position: 'relative', width: '100%' }}>
      <button
        type="button"
        data-testid="category-picker-trigger"
        aria-expanded={isOpen}
        onClick={() => setIsOpen((prev) => !prev)}
        style={{
          width: '100%',
          minHeight: '42px',
          padding: '9px 12px',
          borderRadius: '10px',
          border: isOpen ? '1.5px solid #BF935A' : '1.5px solid #D5CEC4',
          backgroundColor: '#FFFFFF',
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
        <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', flex: 1 }}>
          <span style={{ color: '#9E743F', fontWeight: 700, marginRight: '6px' }}>
            {selectedFolder.code}
          </span>
          {selectedFolder.name}
        </span>
        <ChevronDown
          size={16}
          style={{
            flexShrink: 0,
            color: '#686869',
            transform: isOpen ? 'rotate(180deg)' : 'rotate(0deg)',
            transition: 'transform 0.15s ease',
          }}
        />
      </button>

      {isOpen && (
        <div
          style={{
            position: 'absolute',
            top: 'calc(100% + 4px)',
            left: 0,
            right: 0,
            zIndex: 90,
            border: '1px solid #D5CEC4',
            borderRadius: '12px',
            backgroundColor: '#FAF8F5',
            boxShadow: '0 12px 30px rgba(12, 12, 13, 0.16)',
            padding: '10px',
            display: 'flex',
            flexDirection: 'column',
            gap: '8px',
          }}
        >
          {/* Segment Tabs: Concept Design | Construction Design | Other */}
          <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap' }}>
            {(
              [
                { id: 'CONCEPT', label: 'Concept Design (6)' },
                { id: 'CONSTRUCTION', label: 'Construction Design (9)' },
                { id: 'OTHER', label: 'Other (1)' },
              ] as const
            ).map((tab) => {
              const active = !search.trim() && segment === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => {
                    setSearch('');
                    setSegment(tab.id);
                  }}
                  data-testid={`category-segment-${tab.id}`}
                  style={{
                    padding: '5px 10px',
                    borderRadius: '999px',
                    border: active ? '1px solid #BF935A' : '1px solid #E5DFD5',
                    backgroundColor: active ? '#BF935A' : '#FFFFFF',
                    color: active ? '#FFFFFF' : '#352618',
                    fontSize: '11.5px',
                    fontWeight: 600,
                    cursor: 'pointer',
                  }}
                >
                  {tab.label}
                </button>
              );
            })}
          </div>

          {/* Searchable Input */}
          <div style={{ position: 'relative' }}>
            <Search
              size={13}
              style={{
                position: 'absolute',
                left: '10px',
                top: '50%',
                transform: 'translateY(-50%)',
                color: '#86868B',
              }}
            />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search category or sub-category (e.g. Ceiling, Plumbing, Site)..."
              data-testid="category-picker-search"
              style={{
                width: '100%',
                padding: '7px 10px 7px 30px',
                borderRadius: '8px',
                border: '1px solid #D1D5DB',
                backgroundColor: '#FFFFFF',
                fontSize: '12.5px',
                boxSizing: 'border-box',
              }}
            />
          </div>

          {/* Sub-category Options */}
          <div
            style={{
              maxHeight: '170px',
              overflowY: 'auto',
              display: 'flex',
              flexDirection: 'column',
              gap: '4px',
              backgroundColor: '#FFFFFF',
              borderRadius: '8px',
              border: '1px solid #EFECE6',
              padding: '4px',
            }}
          >
            {filteredFolders.length === 0 ? (
              <div style={{ padding: '10px', textAlign: 'center', fontSize: '12px', color: '#86868B' }}>
                No matching category found.
              </div>
            ) : (
              filteredFolders.map((folder) => {
                const isSelected = folder.id === selectedFolder.id;
                return (
                  <button
                    key={folder.id}
                    type="button"
                    onClick={() => {
                      onChange(folder);
                      setSearch('');
                      setIsOpen(false);
                    }}
                    data-testid={`category-option-${folder.id}`}
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      gap: '8px',
                      padding: '7px 10px',
                      borderRadius: '7px',
                      border: 'none',
                      backgroundColor: isSelected ? '#F9F4EF' : 'transparent',
                      color: isSelected ? '#352618' : '#1F2937',
                      fontSize: '12.5px',
                      fontWeight: isSelected ? 700 : 500,
                      textAlign: 'left',
                      cursor: 'pointer',
                    }}
                  >
                    <span>
                      <span style={{ color: '#9E743F', fontWeight: 700, marginRight: '6px' }}>
                        {folder.code}
                      </span>
                      {folder.name}
                    </span>
                    {isSelected && <Check size={14} color="#BF935A" />}
                  </button>
                );
              })
            )}
          </div>
        </div>
      )}
    </div>
  );
};
