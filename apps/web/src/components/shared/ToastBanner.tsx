import React, { useEffect, useRef } from 'react';
import { CheckCircle2, AlertCircle, Info, X } from 'lucide-react';

export type ToastType = 'success' | 'error' | 'info';

export interface ToastBannerProps {
  message: string | null | undefined;
  type?: ToastType;
  onDismiss: () => void;
  /** Auto-dismiss delay in ms for success/info (default 4000). Errors stay 6000ms unless 0. */
  durationMs?: number;
}

/**
 * Industry-standard floating toast notification that overlays the top corner
 * without shifting page layout, and auto-dismisses after a few seconds.
 */
export function ToastBanner({
  message,
  type = 'success',
  onDismiss,
  durationMs,
}: ToastBannerProps) {
  const effectiveDelay = durationMs ?? (type === 'error' ? 6000 : 4000);
  const onDismissRef = useRef(onDismiss);
  onDismissRef.current = onDismiss;

  useEffect(() => {
    if (!message || effectiveDelay <= 0) return;
    const timer = window.setTimeout(() => {
      onDismissRef.current();
    }, effectiveDelay);
    return () => window.clearTimeout(timer);
  }, [message, type, effectiveDelay]);

  if (!message) return null;

  const isError = type === 'error';
  const isInfo = type === 'info';

  const bg = isError ? '#FEF3F2' : isInfo ? '#EFF8FF' : '#ECFDF3';
  const border = isError ? '#FECDCA' : isInfo ? '#B2DDFF' : '#ABEFC6';
  const color = isError ? '#B42318' : isInfo ? '#175CD3' : '#027A48';

  const Icon = isError ? AlertCircle : isInfo ? Info : CheckCircle2;

  return (
    <div
      role={isError ? 'alert' : 'status'}
      aria-live={isError ? 'assertive' : 'polite'}
      style={{
        position: 'fixed',
        top: 16,
        right: 16,
        left: 'auto',
        maxWidth: 'min(420px, calc(100vw - 32px))',
        zIndex: 9999,
        padding: '12px 14px',
        borderRadius: '12px',
        background: bg,
        border: `1px solid ${border}`,
        color,
        boxShadow: '0 10px 28px rgba(16, 24, 40, 0.14)',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'space-between',
        gap: '10px',
        fontSize: '13px',
        fontWeight: 600,
        lineHeight: 1.4,
      }}
    >
      <div style={{ display: 'flex', alignItems: 'center', gap: '8px', minWidth: 0 }}>
        <Icon size={16} style={{ flexShrink: 0 }} />
        <span style={{ wordBreak: 'break-word' }}>{message}</span>
      </div>
      <button
        type="button"
        onClick={onDismiss}
        aria-label="Dismiss notification"
        style={{
          background: 'transparent',
          border: 'none',
          color: 'inherit',
          cursor: 'pointer',
          padding: 4,
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          borderRadius: '6px',
          flexShrink: 0,
        }}
      >
        <X size={14} />
      </button>
    </div>
  );
}
