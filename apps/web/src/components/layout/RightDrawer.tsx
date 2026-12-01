import React, { useEffect } from 'react';

interface RightDrawerProps {
  onClose: () => void;
  isMobile?: boolean;
  label: string;
  testId?: string;
  children: React.ReactNode;
}

export function RightDrawer({ onClose, isMobile, label, testId, children }: RightDrawerProps) {
  useEffect(() => {
    const handleEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    document.addEventListener('keydown', handleEscape);
    return () => document.removeEventListener('keydown', handleEscape);
  }, [onClose]);

  return (
    <div
      style={{
        position: 'fixed',
        inset: 0,
        zIndex: 1300,
        backgroundColor: 'rgba(12, 12, 13, 0.42)',
        backdropFilter: 'blur(3px)',
        display: 'flex',
        justifyContent: 'flex-end',
      }}
      onClick={onClose}
      data-testid={testId && testId + '-overlay'}
    >
      <aside
        role="dialog"
        aria-modal="true"
        aria-label={label}
        data-testid={testId}
        onClick={(e) => e.stopPropagation()}
        style={{
          width: isMobile ? '86vw' : '360px',
          maxWidth: 'min(380px, 100vw)',
          height: '100%',
          backgroundColor: '#FFFFFF',
          boxShadow: '-12px 0 36px rgba(12, 12, 13, 0.16)',
          display: 'flex',
          flexDirection: 'column',
          boxSizing: 'border-box',
          overflowY: 'auto',
        }}
      >
        {children}
      </aside>
    </div>
  );
}
