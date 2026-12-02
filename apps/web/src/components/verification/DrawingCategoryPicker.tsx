import React, { useState, useMemo } from 'react';
import { Search, Check } from 'lucide-react';
import { DRAWING_FOLDER_CATALOG, DrawingFolderOption } from '../../utils/drawingNaming';

export interface DrawingCategoryPickerProps {
  value: string; // folder id e.g. '01_SITE_DRGS'
  onChange: (folder: DrawingFolderOption) => void;
}

type SegmentType = 'CONCEPT' | 'CONSTRUCTION' | 'OTHER';

export const DrawingCategoryPicker: React.FC<DrawingCategoryPickerProps> = ({ value, onChange }) => {
  const selectedFolder =
    DRAWING_FOLDER_CATALOG.find((f) => f.id === value) || DRAWING_FOLDER_CATALOG[0];

  const [segment, setSegment] = useState<SegmentType>(selectedFolder.phase);
  const [search, setSearch] = useState('');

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
    <div
      data-testid="drawing-category-picker"
      style={{
        border: '1px solid #E5DFD5',
        borderRadius: '12px',
        backgroundColor: '#FAF8F5',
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
          maxHeight: '150px',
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
                onClick={() => onChange(folder)}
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
  );
};
