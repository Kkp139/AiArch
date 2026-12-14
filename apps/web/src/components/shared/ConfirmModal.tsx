import React from 'react';
import { AlertTriangle, X } from 'lucide-react';

export interface ConfirmModalProps {
  isOpen: boolean;
  title: string;
  message: string;
  confirmLabel?: string;
  cancelLabel?: string;
  variant?: 'danger' | 'warning' | 'primary';
  busy?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}

export const ConfirmModal: React.FC<ConfirmModalProps> = ({
  isOpen,
  title,
  message,
  confirmLabel = 'Confirm',
  cancelLabel = 'Cancel',
  variant = 'danger',
  busy = false,
  onConfirm,
  onCancel,
}) => {
  if (!isOpen) return null;

  const confirmBg =
    variant === 'danger' ? '#DC2626' : variant === 'warning' ? '#D97706' : '#BF935A';
  const iconBg =
    variant === 'danger' ? '#FEF2F2' : variant === 'warning' ? '#FFFBEB' : '#F9F4EF';
  const iconColor =
    variant === 'danger' ? '#DC2626' : variant === 'warning' ? '#D97706' : '#BF935A';

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="confirm-modal-title"
      style={{
        position: 'fixed',
        inset: 0,
        zIndex: 1200,
        backgroundColor: 'rgba(12, 12, 13, 0.55)',
        backdropFilter: 'blur(3px)',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        padding: '16px',
      }}
      onClick={() => {
        if (!busy) onCancel();
      }}
    >
      <div
        style={{
          width: '100%',
          maxWidth: '420px',
          maxHeight: 'min(90vh, calc(100dvh - 32px))',
          overflowY: 'auto',
          background: '#FFFFFF',
          borderRadius: '18px',
          border: '1px solid #EAE6E1',
          boxShadow: '0 20px 50px rgba(12, 12, 13, 0.22)',
          padding: '22px',
          boxSizing: 'border-box',
        }}
        onClick={(e) => e.stopPropagation()}
      >
        <div style={{ display: 'flex', alignItems: 'flex-start', gap: '12px' }}>
          <div
            style={{
              width: '40px',
              height: '40px',
              borderRadius: '12px',
              background: iconBg,
              color: iconColor,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              flexShrink: 0,
            }}
          >
            <AlertTriangle size={20} />
          </div>
          <div style={{ flex: 1, minWidth: 0 }}>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px' }}>
              <h3
                id="confirm-modal-title"
                style={{ margin: 0, fontSize: '16px', fontWeight: 700, color: '#1D1D1F' }}
              >
                {title}
              </h3>
              <button
                type="button"
                disabled={busy}
                onClick={onCancel}
                aria-label="Close"
                style={{
                  background: '#F5F5F7',
                  border: 'none',
                  borderRadius: '50%',
                  width: '28px',
                  height: '28px',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  cursor: busy ? 'not-allowed' : 'pointer',
                  color: '#4A4A4C',
                }}
              >
                <X size={15} />
              </button>
            </div>
            <p style={{ margin: '8px 0 0', fontSize: '13.5px', lineHeight: 1.5, color: '#4A4A4C' }}>
              {message}
            </p>
          </div>
        </div>

        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '10px', marginTop: '20px' }}>
          <button
            type="button"
            disabled={busy}
            onClick={onCancel}
            style={{
              padding: '9px 16px',
              borderRadius: '10px',
              border: '1px solid #D5CEC4',
              background: '#FFFFFF',
              color: '#1D1D1F',
              fontSize: '13.5px',
              fontWeight: 600,
              cursor: busy ? 'not-allowed' : 'pointer',
            }}
          >
            {cancelLabel}
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={onConfirm}
            style={{
              padding: '9px 18px',
              borderRadius: '10px',
              border: 'none',
              background: confirmBg,
              color: '#FFFFFF',
              fontSize: '13.5px',
              fontWeight: 700,
              cursor: busy ? 'not-allowed' : 'pointer',
              opacity: busy ? 0.7 : 1,
            }}
          >
            {busy ? 'Please wait...' : confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
};
