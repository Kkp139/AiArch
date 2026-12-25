import React, { useState, useRef, useEffect } from 'react';
import {
  Bell,
  ArrowLeft,
  ChevronDown,
  Calendar,
  Check,
  CheckCheck,
  Download,
} from 'lucide-react';
import { UserRole } from '../../context/AuthContext';
import { InAppNotificationItem } from '../layout/Shell';
import { usePwaInstall } from '../../pwa/usePwaInstall';
import { formatDateDDMMYYYY } from '../../utils/dateFormat';
import './desktop.css';

export interface DesktopTopNavProps {
  user: {
    fullName: string;
    role: UserRole;
    email?: string;
    username?: string;
    avatarUrl?: string | null;
  };
  notifications?: InAppNotificationItem[];
  unreadCount?: number;
  searchValue?: string;
  onSearchChange?: (value: string) => void;
  onOpenNotifications?: () => void;
  onMarkAllNotificationsRead?: () => void;
  onNotificationClick?: (notif: InAppNotificationItem) => void;
  onNavigateModule?: (moduleId: string, subTab?: string) => void;
  activeModule?: string;
  onBackToDashboard?: () => void;
  onOpenProfileSlidebar?: () => void;
  onChangePassword?: () => void;
  onLogout?: () => void;
}

export const DesktopTopNav: React.FC<DesktopTopNavProps> = ({
  user,
  notifications = [],
  unreadCount,
  searchValue = '',
  onSearchChange,
  onOpenNotifications,
  onMarkAllNotificationsRead,
  onNotificationClick,
  onNavigateModule,
  activeModule = 'dashboard',
  onBackToDashboard,
  onOpenProfileSlidebar,
}) => {
  const [internalSearch, setInternalSearch] = useState(searchValue);
  const [isNotifOpen, setIsNotifOpen] = useState(false);
  const [avatarImgError, setAvatarImgError] = useState(false);
  const { canShowInstallButton, triggerInstall } = usePwaInstall();

  useEffect(() => {
    setAvatarImgError(false);
  }, [user.avatarUrl]);

  const notifRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    setInternalSearch(searchValue);
  }, [searchValue]);

  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      if (notifRef.current && !notifRef.current.contains(event.target as Node)) {
        setIsNotifOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  const computedUnread =
    unreadCount !== undefined ? unreadCount : notifications.filter((n) => !n.isRead).length;

  const handleSearchChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const val = e.target.value;
    setInternalSearch(val);
    onSearchChange?.(val);
  };

  const handleNotificationsClick = () => {
    onOpenNotifications?.();
    setIsNotifOpen((prev) => !prev);
  };

  const handleGoDashboard = () => {
    if (onBackToDashboard) {
      onBackToDashboard();
    } else {
      onNavigateModule?.('dashboard');
    }
  };

  return (
    <header
      className="desktop-topnav"
      data-testid="desktop-topnav"
      style={{
        display: 'grid',
        gridTemplateColumns: '1fr auto 1fr',
        alignItems: 'center',
        gap: '16px',
      }}
    >
      {/* Left: Logo Only */}
      <div style={{ display: 'flex', alignItems: 'center', gap: '12px', justifySelf: 'start' }}>
        <button
          type="button"
          onClick={handleGoDashboard}
          aria-label="Go to Dashboard"
          data-testid="desktop-brand-logo-btn"
          style={{
            background: 'transparent',
            border: 'none',
            padding: 0,
            cursor: 'pointer',
            display: 'inline-flex',
            alignItems: 'center',
            justifyContent: 'center',
          }}
        >
          <img
            src="/assets/auth/asf_logo.svg"
            alt="A&F Design"
            style={{
              height: '34px',
              width: 'auto',
              objectFit: 'contain',
              display: 'block',
            }}
          />
        </button>
      </div>

      {/* Center: Floating Profile Pill (Figma 01.01 / Home) */}
      <button
        type="button"
        onClick={() => {
          setIsNotifOpen(false);
          onOpenProfileSlidebar?.();
        }}
        aria-label="Open Profile Menu"
        data-testid="topbar-user-name-btn"
        style={{
          justifySelf: 'center',
          display: 'inline-flex',
          alignItems: 'center',
          gap: '8px',
          padding: '4px 12px 4px 4px',
          borderRadius: '999px',
          border: '1px solid #ECECEF',
          backgroundColor: '#FFFFFF',
          color: '#1D1D1F',
          fontSize: '13.5px',
          fontWeight: 600,
          cursor: 'pointer',
          whiteSpace: 'nowrap',
          boxShadow: '0 2px 8px rgba(29, 29, 31, 0.05)',
        }}
      >
        <span
          aria-hidden="true"
          style={{
            width: '30px',
            height: '30px',
            borderRadius: '50%',
            backgroundColor: '#F9F4EF',
            border: '1px solid #EBDECC',
            color: '#503E26',
            fontSize: '11.5px',
            fontWeight: 700,
            display: 'inline-flex',
            alignItems: 'center',
            justifyContent: 'center',
            flexShrink: 0,
            overflow: 'hidden',
          }}
        >
          {user.avatarUrl && !avatarImgError ? (
            <img
              src={user.avatarUrl}
              alt=""
              onError={() => setAvatarImgError(true)}
              style={{ width: '100%', height: '100%', objectFit: 'cover' }}
            />
          ) : (
            (user.fullName || 'U')
              .trim()
              .split(/\s+/)
              .slice(0, 2)
              .map((p) => p[0] || '')
              .join('')
              .toUpperCase()
          )}
        </span>
        <span>{user.fullName}</span>
        <ChevronDown size={14} color="#686869" />
      </button>

      {/* Right Action Icons: Install App & Notifications */}
      <div className="desktop-topnav-actions" style={{ justifySelf: 'end', display: 'flex', alignItems: 'center', gap: '10px' }}>
        {canShowInstallButton && (
          <button
            type="button"
            onClick={triggerInstall}
            title="Install A&F Design App"
            aria-label="Install App"
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: '6px',
              padding: '7px 13px',
              borderRadius: '999px',
              border: '1px solid #E5DFD5',
              backgroundColor: '#FAF8F5',
              color: '#352618',
              fontSize: '12.5px',
              fontWeight: 600,
              cursor: 'pointer',
              whiteSpace: 'nowrap',
            }}
          >
            <Download size={14} color="#BF935A" />
            <span>Install App</span>
          </button>
        )}

        {/* Notifications Popover */}
        <div className="desktop-notifications-wrapper" ref={notifRef}>
          <button
            type="button"
            className="desktop-notifications-btn"
            onClick={handleNotificationsClick}
            title="Notifications"
            aria-label="Notifications"
            aria-expanded={isNotifOpen}
            data-testid="notifications-btn"
          >
            <Bell size={19} />
            {computedUnread > 0 && (
              <span className="desktop-unread-badge" data-testid="unread-badge">
                {computedUnread > 9 ? '9+' : computedUnread}
              </span>
            )}
          </button>

          {isNotifOpen && (
            <div className="desktop-notifications-popover" data-testid="notifications-popover">
              <div className="desktop-popover-header">
                <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                  <span>Studio Notifications</span>
                  {computedUnread > 0 && (
                    <span className="desk-pill red">{computedUnread} unread</span>
                  )}
                </div>
                {computedUnread > 0 && onMarkAllNotificationsRead && (
                  <button
                    type="button"
                    onClick={onMarkAllNotificationsRead}
                    style={{
                      background: 'none',
                      border: 'none',
                      color: 'var(--desk-gold)',
                      fontSize: '12px',
                      fontWeight: 600,
                      cursor: 'pointer',
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: '4px',
                    }}
                    data-testid="mark-all-notifications-read"
                  >
                    <CheckCheck size={14} />
                    <span>Mark all read</span>
                  </button>
                )}
              </div>

              <div className="desktop-notif-list">
                {notifications.length === 0 ? (
                  <div
                    style={{
                      padding: '28px 16px',
                      textAlign: 'center',
                      color: 'var(--desk-text-muted)',
                      fontSize: '13px',
                    }}
                  >
                    <Bell size={22} style={{ marginBottom: '8px', opacity: 0.4 }} />
                    <div style={{ fontWeight: 600, color: 'var(--desk-text-secondary)' }}>
                      You are all caught up
                    </div>
                    <div style={{ fontSize: '12px', marginTop: '4px' }}>
                      Meeting invitations, approvals, and target updates appear here.
                    </div>
                  </div>
                ) : (
                  notifications.map((notif) => (
                    <button
                      key={notif.id}
                      type="button"
                      className={`desktop-notif-item ${!notif.isRead ? 'unread' : ''}`}
                      onClick={() => {
                        onNotificationClick?.(notif);
                        setIsNotifOpen(false);
                      }}
                      data-testid={`notification-item-${notif.id}`}
                    >
                      <div
                        style={{
                          width: '32px',
                          height: '32px',
                          borderRadius: '8px',
                          background: 'var(--desk-white)',
                          border: '1px solid var(--desk-border-subtle)',
                          color: 'var(--desk-gold)',
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'center',
                          flexShrink: 0,
                        }}
                      >
                        {notif.category === 'MEETING' ? (
                          <Calendar size={15} />
                        ) : (
                          <Check size={15} />
                        )}
                      </div>
                      <div style={{ flex: 1, minWidth: 0 }}>
                        <div
                          style={{
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'space-between',
                            gap: '8px',
                            marginBottom: '2px',
                          }}
                        >
                          <span className="desk-pill gold" style={{ fontSize: '10px', padding: '1px 7px' }}>
                            {notif.category}
                          </span>
                          <span style={{ fontSize: '11px', color: 'var(--desk-text-muted)' }}>
                            {notif.createdAt ? formatDateDDMMYYYY(notif.createdAt, '') : ''}
                          </span>
                        </div>
                        <div
                          style={{
                            fontSize: '13px',
                            fontWeight: 600,
                            color: 'var(--desk-text-primary)',
                            marginBottom: '2px',
                          }}
                        >
                          {notif.title}
                        </div>
                        <div
                          style={{
                            fontSize: '12px',
                            color: 'var(--desk-text-secondary)',
                            lineHeight: 1.4,
                          }}
                        >
                          {notif.message}
                        </div>
                      </div>
                    </button>
                  ))
                )}
              </div>
            </div>
          )}
        </div>

      </div>
    </header>
  );
};
