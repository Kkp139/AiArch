import React from 'react';
import { ChevronRight, FolderTree, AlertTriangle } from 'lucide-react';
import { DRAWING_FOLDER_CATALOG } from '../../utils/drawingNaming';

interface VerificationDestinationPathBoxProps {
  projectName?: string;
  projectCode?: string;
  phaseGroup?: string;
  categoryCode?: string;
  categoryName: string;
  drawingTitle?: string;
  fileKey?: string;
  compact?: boolean;
}

function formatPhaseLabel(rawPhase?: string, categoryCode?: string, categoryName?: string): string {
  const upper = (rawPhase || '').toUpperCase();
  if (upper.startsWith('CONCEPT')) return 'Concept Design';
  if (upper.startsWith('CONSTRUCTION')) return 'Construction Design';
  if (upper === 'OTHER') return 'Other';

  const catalogMatch = DRAWING_FOLDER_CATALOG.find(
    (f) => f.id === categoryCode || f.name.toLowerCase() === (categoryName || '').trim().toLowerCase(),
  );
  if (catalogMatch) {
    if (catalogMatch.phase === 'CONCEPT') return 'Concept Design';
    if (catalogMatch.phase === 'CONSTRUCTION') return 'Construction Design';
    return 'Other';
  }
  return 'Project Vault';
}

function extractDisplayFileName(fileKey?: string, drawingTitle?: string): string {
  if (fileKey) {
    const base = fileKey.split('/').pop() || '';
    const cleaned = base.replace(/^\d{10,}[_-]/, '');
    if (cleaned) return cleaned;
  }
  return drawingTitle || 'Drawing file';
}

export const VerificationDestinationPathBox: React.FC<VerificationDestinationPathBoxProps> = ({
  projectName,
  projectCode,
  phaseGroup,
  categoryCode,
  categoryName,
  drawingTitle,
  fileKey,
  compact = false,
}) => {
  const phaseLabel = formatPhaseLabel(phaseGroup, categoryCode, categoryName);
  const isOtherPath =
    categoryCode === '16_OTHER' ||
    phaseLabel === 'Other' ||
    (categoryName || '').toLowerCase().includes('other reference');
  const projectLabel = projectName
    ? projectCode
      ? `${projectName} (${projectCode})`
      : projectName
    : projectCode || 'Project';
  const fileName = extractDisplayFileName(fileKey, drawingTitle);

  return (
    <div
      data-testid="verification-destination-path"
      style={{
        background: isOtherPath ? '#FFFBEB' : '#FAF8F5',
        border: `1px solid ${isOtherPath ? '#FDE68A' : '#E6DFD3'}`,
        borderRadius: '14px',
        padding: compact ? '12px 14px' : '14px 16px',
        marginBottom: compact ? '0px' : '16px',
        display: 'flex',
        flexDirection: 'column',
        gap: '8px',
      }}
    >
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px', flexWrap: 'wrap' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '7px' }}>
          <FolderTree size={15} color={isOtherPath ? '#B45309' : '#BF935A'} />
          <span
            style={{
              fontSize: '11.5px',
              fontWeight: 800,
              textTransform: 'uppercase',
              letterSpacing: '0.04em',
              color: isOtherPath ? '#92400E' : '#695132',
            }}
          >
            Save Path on Approval
          </span>
        </div>
        {isOtherPath && (
          <span
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: '4px',
              fontSize: '11px',
              fontWeight: 700,
              color: '#92400E',
              background: '#FEF3C7',
              padding: '2px 8px',
              borderRadius: '999px',
            }}
          >
            <AlertTriangle size={11} /> Other — Verify Path
          </span>
        )}
      </div>

      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          flexWrap: 'wrap',
          gap: '4px',
          fontSize: compact ? '12px' : '13px',
          fontWeight: 600,
          color: '#1D1D1F',
          lineHeight: 1.5,
          wordBreak: 'break-word',
        }}
      >
        <span style={{ color: '#352618', fontWeight: 700 }}>{projectLabel}</span>
        <ChevronRight size={13} color="#9CA3AF" style={{ flexShrink: 0 }} />
        <span style={{ color: '#686869' }}>{phaseLabel}</span>
        <ChevronRight size={13} color="#9CA3AF" style={{ flexShrink: 0 }} />
        <span
          style={{
            background: '#FFFFFF',
            border: '1px solid #E5DFD5',
            borderRadius: '6px',
            padding: '1px 7px',
            color: '#352618',
            fontWeight: 700,
          }}
        >
          {categoryName}
        </span>
        <ChevronRight size={13} color="#9CA3AF" style={{ flexShrink: 0 }} />
        <span style={{ color: '#027A48', fontWeight: 700 }}>{fileName}</span>
      </div>
    </div>
  );
};
