import { RightDrawer } from '../layout/RightDrawer';
import React, { useState, useEffect, useCallback } from 'react';
import {
  X,
  Bell,
  CheckCheck,
  Calendar,
  CreditCard,
  ShieldCheck,
  Clock,
  MessageSquare,
  Megaphone,
  Target,
} from 'lucide-react';
import { InAppNotificationItem } from '../layout/Shell';
import { AuthHeadersInput, formatShortDateTime, resolveAuthHeaders } from './mobileAuth';

export interface MobileNotificationsSheetProps {
  isOpen: boolean;
  isMobile?: boolean;
  onClose: () => void;
  notifications?: InAppNotificationItem[];
  unreadCount?: number;
  authHeaders?: Record<string, string>;
  getAuthHeaders?: AuthHeadersInput;
  onMarkAllRead?: () => void;
  onNotificationClick?: (notification: InAppNotificationItem) => void;
}

function getCategoryStyle(category: string) {
  switch ((category || '').toUpperCase()) {
    case 'MEETING':
      return { bg: 'rgba(191,147,90,0.14)', color: '#9E743F', icon: Calendar };
    case 'PAYMENT':
      return { bg: '#ECFDF3', color: '#027A48', icon: CreditCard };
    case 'VERIFICATION':
      return { bg: '#EFF8FF', color: '#175CD3', icon: ShieldCheck };
    case 'CHAT':
      return { bg: '#F4F3FF', color: '#5925DC', icon: MessageSquare };
    case 'ANNOUNCEMENT':
      return { bg: '#FFF4ED', color: '#B93815', icon: Megaphone };
    case 'TARGET':
      return { bg: '#FEF3F2', color: '#B42318', icon: Target };
    default:
      return { bg: '#F2F4F7', color: '#344054', icon: Bell };
  }
}

export const MobileNotificationsSheet: React.FC<MobileNotificationsSheetProps> = ({
  isOpen,
  isMobile,
  onClose,
  notifications: propNotifications,
  unreadCount: propUnreadCount,
  authHeaders,
  getAuthHeaders,
  onMarkAllRead,
  onNotificationClick,
}) => {
  const [localNotifications, setLocalNotifications] = useState<InAppNotificationItem[]>([]);
  const [localUnread, setLocalUnread] = useState(0);
  const [timeFilter, setTimeFilter] = useState<'ALL' | '24H' | '7D' | '1M'>('ALL');

  const fetchNotifications = useCallback(async () => {
    try {
      const headers = resolveAuthHeaders(authHeaders ?? getAuthHeaders);
      const res = await fetch('/api/notifications', { headers });
      if (res.ok) {
        const data = await res.json();
        setLocalNotifications(data.notifications || []);
        setLocalUnread(
          typeof data.unreadCount === 'number'
            ? data.unreadCount
            : (data.notifications || []).filter((n: any) => !n.isRead).length
        );
      }
    } catch {
      // Leave clean empty state
    }
  }, [authHeaders, getAuthHeaders]);

  useEffect(() => {
    if (isOpen && !propNotifications) {
      fetchNotifications();
    }
  }, [isOpen, propNotifications, fetchNotifications]);

  if (!isOpen) return null;

  const notifications = propNotifications ?? localNotifications;
  const filteredNotifications = React.useMemo(() => {
    if (timeFilter === 'ALL') return notifications;
    const now = Date.now();
    const cutoffMs =
      timeFilter === '24H'
        ? now - 24 * 60 * 60 * 1000
        : timeFilter === '7D'
          ? now - 7 * 24 * 60 * 60 * 1000
          : now - 30 * 24 * 60 * 60 * 1000;
    return notifications.filter((n) => {
      const ts = new Date(n.createdAt).getTime();
      return !Number.isNaN(ts) && ts >= cutoffMs;
    });
  }, [notifications, timeFilter]);
  const unreadCount =
    typeof propUnreadCount === 'number' ? propUnreadCount : localUnread;

  const handleMarkAll = async () => {
    if (onMarkAllRead) {
      onMarkAllRead();
      return;
    }
    try {
      const headers = resolveAuthHeaders(authHeaders ?? getAuthHeaders, true);
      await fetch('/api/notifications/read-all', {
        method: 'POST',
        headers,
        body: JSON.stringify({}),
      });
      await fetchNotifications();
    } catch {
      await fetchNotifications();
    }
  };

  const handleClickNotification = async (notif: InAppNotificationItem) => {
    if (onNotificationClick) {
      onNotificationClick(notif);
      return;
    }
    try {
      if (!notif.isRead) {
        const headers = resolveAuthHeaders(authHeaders ?? getAuthHeaders, true);
        await fetch(`/api/notifications/${encodeURIComponent(notif.id)}/read`, {
          method: 'POST',
          headers,
          body: JSON.stringify({}),
        });
        await fetchNotifications();
      }
    } catch {
      // ignore
    }
  };

  return (
    <RightDrawer onClose={onClose} isMobile={isMobile} label="Notifications" testId="notifications-drawer">
        <div
          style={{
            padding: '18px 20px 14px 20px',
            borderBottom: '1px solid #F0F0F2',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
          }}
        >
          <div>
            <h3 style={{ fontSize: '18px', fontWeight: 800, margin: 0, color: '#0C0C0D' }}>
              Notifications
            </h3>
            <span style={{ fontSize: '12px', color: '#686869' }}>
              {unreadCount > 0 ? `${unreadCount} unread updates` : 'All caught up'}
            </span>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
            {unreadCount > 0 && (
              <button
                type="button"
                onClick={handleMarkAll}
                style={{
                  background: '#F4EFEA',
                  border: 'none',
                  borderRadius: '10px',
                  padding: '6px 10px',
                  fontSize: '11px',
                  fontWeight: 700,
                  color: '#352618',
                  display: 'flex',
                  alignItems: 'center',
                  gap: '4px',
                  cursor: 'pointer',
                }}
              >
                <CheckCheck size={14} /> Mark Read
              </button>
            )}

            <button
              type="button"
              onClick={onClose}
              aria-label="Close notifications"
              style={{
                background: '#F5F5F7',
                border: 'none',
                borderRadius: '50%',
                width: '32px',
                height: '32px',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                color: '#4A4A4C',
                cursor: 'pointer',
              }}
            >
              <X size={18} />
            </button>
          </div>
        </div>

        {/* Time Range Filter Bar */}
        <div
          style={{
            display: 'flex',
            gap: '6px',
            padding: '10px 16px',
            borderBottom: '1px solid #F0F0F2',
            background: '#FAF8F5',
            flexWrap: 'wrap',
          }}
        >
          {[
            { id: 'ALL' as const, label: 'All' },
            { id: '24H' as const, label: 'Last 24h' },
            { id: '7D' as const, label: 'Last 7 Days' },
            { id: '1M' as const, label: '1 Month' },
          ].map((opt) => {
            const active = timeFilter === opt.id;
            return (
              <button
                key={opt.id}
                type="button"
                data-testid={`notif-filter-${opt.id}`}
                onClick={() => setTimeFilter(opt.id)}
                style={{
                  border: active ? '1px solid #352618' : '1px solid #E5DFD5',
                  background: active ? '#352618' : '#FFFFFF',
                  color: active ? '#FFFFFF' : '#4A4A4C',
                  borderRadius: '999px',
                  padding: '5px 11px',
                  fontSize: '11.5px',
                  fontWeight: 700,
                  cursor: 'pointer',
                }}
              >
                {opt.label}
              </button>
            );
          })}
        </div>

        <div
          style={{
            flex: 1,
            overflowY: 'auto',
            padding: '12px 16px 32px 16px',
            display: 'flex',
            flexDirection: 'column',
            gap: '10px',
          }}
        >
          {filteredNotifications.length === 0 ? (
            <div style={{ textAlign: 'center', padding: '50px 20px', color: '#686869' }}>
              <Bell size={38} color="#979798" style={{ opacity: 0.4, margin: '0 auto 12px auto' }} />
              <div style={{ fontSize: '15px', fontWeight: 700, color: '#0C0C0D', marginBottom: '4px' }}>
                {notifications.length === 0 ? 'No notifications yet' : 'No notifications in this period'}
              </div>
              <div style={{ fontSize: '13px' }}>
                {notifications.length === 0
                  ? 'Updates on drawings, meetings, and payments appear here.'
                  : 'Try switching the time filter above to see older updates.'}
              </div>
            </div>
          ) : (
            filteredNotifications.map((notif) => {
              const cat = getCategoryStyle(notif.category);
              const Icon = cat.icon;
              return (
                <button
                  key={notif.id}
                  type="button"
                  onClick={() => handleClickNotification(notif)}
                  style={{
                    width: '100%',
                    textAlign: 'left',
                    background: notif.isRead ? '#FFFFFF' : '#FCF9F6',
                    borderRadius: '16px',
                    padding: '14px',
                    border: notif.isRead ? '1px solid #F0F0F2' : '1px solid rgba(191, 147, 90, 0.35)',
                    display: 'flex',
                    alignItems: 'flex-start',
                    gap: '12px',
                    cursor: 'pointer',
                  }}
                >
                  <div
                    style={{
                      width: '38px',
                      height: '38px',
                      borderRadius: '12px',
                      background: cat.bg,
                      color: cat.color,
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      flexShrink: 0,
                    }}
                  >
                    <Icon size={18} />
                  </div>

                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div
                      style={{
                        display: 'flex',
                        justifyContent: 'space-between',
                        alignItems: 'center',
                        gap: '8px',
                        marginBottom: '4px',
                      }}
                    >
                      <span style={{ fontSize: '14px', fontWeight: 700, color: '#0C0C0D' }}>
                        {notif.title}
                      </span>
                      {!notif.isRead && (
                        <span
                          style={{
                            width: '8px',
                            height: '8px',
                            borderRadius: '50%',
                            background: '#352618',
                            flexShrink: 0,
                          }}
                        />
                      )}
                    </div>

                    <p style={{ fontSize: '12px', color: '#4A4A4C', margin: '0 0 6px 0', lineHeight: 1.4 }}>
                      {notif.message}
                    </p>

                    <div style={{ fontSize: '11px', color: '#979798', display: 'flex', alignItems: 'center', gap: '4px' }}>
                      <Clock size={11} /> {formatShortDateTime(notif.createdAt)}
                      {notif.projectCode && ` • ${notif.projectCode}`}
                    </div>
                  </div>
                </button>
              );
            })
          )}
        </div>
    </RightDrawer>
  );
};
