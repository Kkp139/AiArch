import React, { useState, useRef, useEffect } from 'react';
import {
  Search,
  Bell,
  X,
  ArrowLeft,
  Calendar,
  Check,
  CheckCheck,
} from 'lucide-react';
import { UserRole } from '../../context/AuthContext';
import { InAppNotificationItem } from '../layout/Shell';
import './desktop.css';

export interface DesktopTopNavProps {
  user: {
    fullName: string;
    role: UserRole;
    email?: string;
    username?: string;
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
    <header className="desktop-topnav" data-testid="desktop-topnav" style={{ gap: '16px' }}>
      {/* Left: Logo Only + Back to Dashboard when inside a module */}
      <div style={{ display: 'flex', alignItems: 'center', gap: '12px', flexShrink: 0 }}>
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
            borderRadius: '10px',
          }}
        >
          <img
            src="/assets/brand/af_logo_circle.jpg"
            alt="A&F Design"
            style={{
              width: '38px',
              height: '38px',
              borderRadius: '10px',
              objectFit: 'cover',
              display: 'block',
            }}
          />
        </button>

        {activeModule !== 'dashboard' && (
          <button
            type="button"
            onClick={handleGoDashboard}
            data-testid="desktop-back-to-dashboard-btn"
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: '6px',
              padding: '7px 13px',
              borderRadius: '10px',
              border: '1px solid #E5DFD5',
              backgroundColor: '#FAF8F5',
              color: '#352618',
              fontSize: '12.5px',
              fontWeight: 600,
              cursor: 'pointer',
              whiteSpace: 'nowrap',
            }}
          >
            <ArrowLeft size={14} />
            <span>Back to Dashboard</span>
          </button>
        )}
      </div>

      {/* Global Search Bar */}
      <div className="desktop-search-container" data-testid="desktop-search-container">
        <Search size={18} className="desktop-search-icon" aria-hidden="true" />
        <input
          type="search"
          className="desktop-search-input"
          placeholder="Search projects, clients, drawings, meetings..."
          value={internalSearch}
          onChange={handleSearchChange}
          aria-label="Global Search"
          data-testid="desktop-global-search-input"
        />
        {internalSearch && (
          <button
            type="button"
            onClick={() => {
              setInternalSearch('');
              onSearchChange?.('');
            }}
            aria-label="Clear search"
            style={{
              background: 'transparent',
              border: 'none',
              cursor: 'pointer',
              color: 'var(--desk-text-muted)',
              display: 'flex',
              alignItems: 'center',
            }}
          >
            <X size={15} />
          </button>
        )}
      </div>

      {/* Right Action Icons & Profile */}
      <div className="desktop-topnav-actions">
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
                            {notif.createdAt ? new Date(notif.createdAt).toLocaleDateString() : ''}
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

        {/* Clickable User Name (opens Profile Slidebar — no profile icon) */}
        <button
          type="button"
          onClick={() => {
            setIsNotifOpen(false);
            onOpenProfileSlidebar?.();
          }}
          aria-label="Open Profile Slidebar"
          data-testid="topbar-user-name-btn"
          style={{
            padding: '7px 14px',
            borderRadius: '10px',
            border: '1px solid #E8E3DC',
            backgroundColor: '#FAF8F5',
            color: '#1E1E1F',
            fontSize: '13.5px',
            fontWeight: 600,
            cursor: 'pointer',
            whiteSpace: 'nowrap',
          }}
        >
          {user.fullName}
        </button>
      </div>
    </header>
  );
};
