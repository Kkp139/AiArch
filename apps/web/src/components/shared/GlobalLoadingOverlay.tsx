import React from 'react';
import { Loader2 } from 'lucide-react';
import { useGlobalNetworkLoading } from '../../utils/networkLoading';

/**
 * Non-intrusive top-center floating studio pill shown when tracked `/api/`
 * requests remain in flight for >= 250ms.
 */
export const GlobalLoadingOverlay: React.FC = () => {
  const isLoading = useGlobalNetworkLoading();

  if (!isLoading) {
    return null;
  }

  return (
    <>
      <style>{`
        @keyframes af-global-spin {
          from { transform: rotate(0deg); }
          to { transform: rotate(360deg); }
        }
      `}</style>
      <div
        data-testid="global-loading-overlay"
        role="status"
        aria-live="polite"
        style={{
          position: 'fixed',
          top: 'calc(12px + var(--sat, 0px))',
          left: '50%',
          transform: 'translateX(-50%)',
          zIndex: 9999,
          pointerEvents: 'none',
          display: 'inline-flex',
          alignItems: 'center',
          gap: '8px',
          padding: '7px 14px',
          borderRadius: '9999px',
          background: 'var(--bg-glass, rgba(255, 255, 255, 0.92))',
          backdropFilter: 'blur(10px)',
          WebkitBackdropFilter: 'blur(10px)',
          border: '1px solid var(--border-strong, #DBDBDF)',
          boxShadow: 'var(--shadow-md, 0 4px 14px rgba(20, 20, 22, 0.08))',
          color: 'var(--text-primary, #1D1D1F)',
          fontFamily: 'var(--font-sans, Inter, -apple-system, sans-serif)',
          fontSize: '12px',
          fontWeight: 500,
          letterSpacing: '0.01em',
          lineHeight: 1,
          userSelect: 'none',
        }}
      >
        <Loader2
          size={14}
          aria-hidden="true"
          style={{
            color: 'var(--accent-gold, #BF935A)',
            animation: 'af-global-spin 0.85s linear infinite',
            flexShrink: 0,
          }}
        />
        <span>Loading...</span>
      </div>
    </>
  );
};
