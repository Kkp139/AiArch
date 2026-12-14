import React from 'react';
import { Check } from 'lucide-react';

export type AnnouncementAudienceCode = 'ALL' | 'STAFF' | 'CLIENT_LEADERS' | 'CLIENT_VIEWERS' | 'AGENCIES';

export const AUDIENCE_OPTIONS: Array<{ code: AnnouncementAudienceCode; label: string }> = [
  { code: 'ALL', label: 'All Studio & Clients' },
  { code: 'STAFF', label: 'Studio Staff' },
  { code: 'CLIENT_LEADERS', label: 'Client Leaders' },
  { code: 'CLIENT_VIEWERS', label: 'Client Viewers' },
  { code: 'AGENCIES', label: 'Agencies' },
];

export function formatAudiencesLabel(audience: string, audiences?: string[]): string {
  const list = Array.isArray(audiences) && audiences.length > 0 ? audiences : [audience];
  if (list.includes('ALL')) return 'All Studio & Clients';
  return list
    .map((code) => AUDIENCE_OPTIONS.find((o) => o.code === code)?.label || code.replace(/_/g, ' '))
    .join(', ');
}

interface AudienceMultiSelectProps {
  selected: AnnouncementAudienceCode[];
  onChange: (next: AnnouncementAudienceCode[]) => void;
}

export function AudienceMultiSelect({ selected, onChange }: AudienceMultiSelectProps) {
  const toggleOption = (code: AnnouncementAudienceCode) => {
    if (code === 'ALL') {
      onChange(['ALL']);
      return;
    }

    const withoutAll = selected.filter((c) => c !== 'ALL');
    const exists = withoutAll.includes(code);
    const next = exists
      ? withoutAll.filter((c) => c !== code)
      : [...withoutAll, code];

    if (next.length === 0) {
      onChange(['ALL']);
      return;
    }

    if (
      next.includes('STAFF') &&
      next.includes('CLIENT_LEADERS') &&
      next.includes('CLIENT_VIEWERS') &&
      next.includes('AGENCIES')
    ) {
      onChange(['ALL']);
      return;
    }

    onChange(next);
  };

  return (
    <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px' }} data-testid="audience-multi-select">
      {AUDIENCE_OPTIONS.map((opt) => {
        const isSelected = selected.includes(opt.code);
        return (
          <button
            key={opt.code}
            type="button"
            onClick={() => toggleOption(opt.code)}
            aria-pressed={isSelected}
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: '6px',
              padding: '7px 12px',
              borderRadius: '999px',
              border: isSelected ? '1.5px solid #352618' : '1.5px solid #D5CEC4',
              background: isSelected ? '#352618' : '#FFFFFF',
              color: isSelected ? '#FFFFFF' : '#1D1D1F',
              fontSize: '12.5px',
              fontWeight: 600,
              cursor: 'pointer',
            }}
          >
            {isSelected && <Check size={13} />}
            <span>{opt.label}</span>
          </button>
        );
      })}
    </div>
  );
}
