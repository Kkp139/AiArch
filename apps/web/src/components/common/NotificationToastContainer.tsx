import React, { useEffect, useState } from 'react';
import { Bell, X } from 'lucide-react';
import { InAppNotificationItem } from '../layout/Shell';

export interface NotificationToastContainerProps {
  toasts: InAppNotificationItem[];
  isMobile?: boolean;
  onDismiss: (id: string) => void;
  onSelect: (notif: InAppNotificationItem) => void;
}

const AUTO_DISMISS_MS = 5000;
const MAX_VISIBLE_TOASTS = 4;

const ToastCard: React.FC<{
  notif: InAppNotificationItem;
  onDismiss: (id: string) => void;
  onSelect: (notif: InAppNotificationItem) => void;
}> = ({ notif, onDismiss, onSelect }) => {
  const [paused, setPaused] = useState(false);

  useEffect(() => {
    if (paused) return;
    const timer = window.setTimeout(() => {
      onDismiss(notif.id);
    }, AUTO_DISMISS_MS);
    return () => window.clearTimeout(timer);
  }, [notif.id, paused, onDismiss]);

  return (
    <div
      role="status"
      aria-live="polite"
      onMouseEnter={() => setPaused(true)}
      onMouseLeave={() => setPaused(false)}
      onClick={() => {
        onDismiss(notif.id);
        onSelect(notif);
      }}
      style={{
        display: 'flex',
        alignItems: 'flex-start',
        gap: '10px',
        backgroundColor: '#FFFFFF',
        border: '1px solid #E5DFD5',
        borderLeft: '4px solid #BF935A',
        borderRadius: '14px',
        padding: '12px 14px',
        boxShadow: '0 12px 28px rgba(34, 24, 16, 0.14)',
        cursor: 'pointer',
        pointerEvents: 'auto',
        transition: 'transform 0.18s ease, opacity 0.18s ease',
      }}
    >
      <div
        style={{
          width: '32px',
          height: '32px',
          borderRadius: '10px',
          backgroundColor: '#352618',
          color: '#FFFFFF',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          flexShrink: 0,
          marginTop: '1px',
        }}
      >
        <Bell size={15} />
      </div>

      <div style={{ flex: 1, minWidth: 0 }}>
        <div
          style={{
            fontSize: '13px',
            fontWeight: 700,
            color: '#1D1D1F',
            lineHeight: 1.3,
            marginBottom: '2px',
            overflow: 'hidden',
            textOverflow: 'ellipsis',
            whiteSpace: 'nowrap',
          }}
        >
          {notif.title}
        </div>
        <div
          style={{
            fontSize: '12px',
            color: '#555558',
            lineHeight: 1.35,
            display: '-webkit-box',
            WebkitLineClamp: 2,
            WebkitBoxOrient: 'vertical',
            overflow: 'hidden',
          }}
        >
          {notif.message}
        </div>
      </div>

      <button
        type="button"
        aria-label="Dismiss notification"
        onClick={(e) => {
          e.stopPropagation();
          onDismiss(notif.id);
        }}
        style={{
          background: 'transparent',
          border: 'none',
          color: '#86868B',
          cursor: 'pointer',
          padding: '4px',
          borderRadius: '8px',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          flexShrink: 0,
        }}
      >
        <X size={15} />
      </button>
    </div>
  );
};

export const NotificationToastContainer: React.FC<NotificationToastContainerProps> = ({
  toasts,
  isMobile = false,
  onDismiss,
  onSelect,
}) => {
  const visible = toasts.slice(0, MAX_VISIBLE_TOASTS);
  if (visible.length === 0) return null;

  return (
    <div
      data-testid="notification-toast-container"
      style={{
        position: 'fixed',
        top: isMobile ? '12px' : '18px',
        right: isMobile ? '12px' : '22px',
        left: isMobile ? '12px' : 'auto',
        width: isMobile ? 'auto' : '360px',
        maxWidth: isMobile ? '440px' : 'calc(100vw - 32px)',
        margin: isMobile ? '0 auto' : undefined,
        zIndex: 9999,
        display: 'flex',
        flexDirection: 'column',
        gap: '8px',
        pointerEvents: 'none',
      }}
    >
      {visible.map((notif) => (
        <ToastCard
          key={notif.id}
          notif={notif}
          onDismiss={onDismiss}
          onSelect={onSelect}
        />
      ))}
    </div>
  );
};
