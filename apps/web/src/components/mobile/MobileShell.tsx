import React, { useState } from 'react';
import {
  Bell,
  Home,
  FolderKanban,
  CalendarDays,
  ArrowLeft,
  ChevronDown,
  Menu,
} from 'lucide-react';
import { UserRole } from '../../context/AuthContext';
import { ProfileSlidebar } from '../layout/ProfileSlidebar';
import './mobile.css';

export interface MobileShellUser {
  id?: string;
  fullName: string;
  username?: string;
  role: UserRole;
  showPricing?: boolean;
  allowMeetings?: boolean;
}

export interface MobileShellProps {
  user: MobileShellUser;
  activeTab: string;
  isInsideModule?: boolean;
  onBackToDashboard?: () => void;
  onTabChange: (tab: string) => void;
  onOpenNotifications: () => void;
  onOpenProfile?: () => void;
  onChangePassword?: () => void;
  onContactSupport?: () => void;
  onDeleteAccount?: () => Promise<void> | void;
  onLogout?: () => void;
  isProfileSlidebarOpen?: boolean;
  onOpenProfileSlidebar?: () => void;
  onCloseProfileSlidebar?: () => void;
  unreadCount?: number;
  children: React.ReactNode;
}

function getRoleSubtitle(role: UserRole): string {
  switch (role) {
    case 'ADMIN':
      return 'Principal Admin';
    case 'STAFF':
      return 'Studio Staff';
    case 'CLIENT_LEADER':
      return 'Client Leader';
    case 'CLIENT_VIEWER':
      return 'Client Viewer';
    default:
      return role;
  }
}

export const MobileShell: React.FC<MobileShellProps> = ({
  user,
  activeTab,
  isInsideModule,
  onBackToDashboard,
  onTabChange,
  onOpenNotifications,
  onOpenProfile,
  onChangePassword,
  onContactSupport,
  onDeleteAccount,
  onLogout,
  isProfileSlidebarOpen,
  onOpenProfileSlidebar,
  onCloseProfileSlidebar,
  unreadCount = 0,
  children,
}) => {
  const [internalSlidebarOpen, setInternalSlidebarOpen] = useState(false);
  const slidebarOpen = isProfileSlidebarOpen !== undefined ? isProfileSlidebarOpen : internalSlidebarOpen;
  const openSlidebar = () => {
    if (onOpenProfileSlidebar) onOpenProfileSlidebar();
    else setInternalSlidebarOpen(true);
  };
  const closeSlidebar = () => {
    if (onCloseProfileSlidebar) onCloseProfileSlidebar();
    else setInternalSlidebarOpen(false);
  };

  const canAccessMeetings =
    user.role === 'ADMIN' ||
    user.role === 'CLIENT_LEADER' ||
    user.role === 'CLIENT_VIEWER';

  const showBackButton = isInsideModule ?? activeTab !== 'home';

  const handleGoHome = () => {
    if (onBackToDashboard) onBackToDashboard();
    else onTabChange('home');
  };

  return (
    <div className="figma-mobile-shell" style={{ boxSizing: 'border-box' }}>
      {/* Top App Header: Logo Only (Left) + User Name Menu Pill (Center) + Bell (Right) */}
      <header
        className="figma-top-header"
        style={{
          boxSizing: 'border-box',
          display: 'grid',
          gridTemplateColumns: '1fr auto 1fr',
          alignItems: 'center',
          gap: '8px',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: '6px', minWidth: 0, justifySelf: 'start' }}>
          <button
            type="button"
            onClick={handleGoHome}
            aria-label="Go to Dashboard"
            data-testid="mobile-brand-logo-btn"
            style={{
              background: 'transparent',
              border: 'none',
              padding: 0,
              cursor: 'pointer',
              display: 'inline-flex',
              alignItems: 'center',
              flexShrink: 0,
            }}
          >
            <img
              src="/assets/auth/asf_logo.svg"
              alt="A&F Design"
              style={{
                height: '30px',
                width: 'auto',
                objectFit: 'contain',
                display: 'block',
                flexShrink: 0,
              }}
            />
          </button>

          {showBackButton && (
            <button
              type="button"
              onClick={handleGoHome}
              data-testid="mobile-back-to-dashboard-btn"
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: '3px',
                padding: '5px 8px',
                borderRadius: '8px',
                border: '1px solid #E5DFD5',
                backgroundColor: '#FAF8F5',
                color: '#352618',
                fontSize: '11px',
                fontWeight: 600,
                cursor: 'pointer',
                whiteSpace: 'nowrap',
              }}
            >
              <ArrowLeft size={12} />
              <span>Back</span>
            </button>
          )}
        </div>

        {/* Center: Clickable User Name + Menu Indicator (opens Profile Slidebar) */}
        <button
          type="button"
          onClick={openSlidebar}
          aria-label="Open Profile Menu"
          data-testid="mobile-topbar-user-name-btn"
          style={{
            justifySelf: 'center',
            display: 'inline-flex',
            alignItems: 'center',
            gap: '6px',
            padding: '6px 12px',
            borderRadius: '999px',
            border: '1px solid #DFD7CC',
            backgroundColor: '#FAF8F5',
            color: '#1E1E1F',
            fontSize: '12.5px',
            fontWeight: 700,
            cursor: 'pointer',
            maxWidth: '155px',
            boxShadow: '0 1px 2px rgba(53, 38, 24, 0.06)',
          }}
        >
          <Menu size={13} color="#9E743F" style={{ flexShrink: 0 }} />
          <span
            style={{
              overflow: 'hidden',
              textOverflow: 'ellipsis',
              whiteSpace: 'nowrap',
            }}
          >
            {user.fullName}
          </span>
          <ChevronDown size={13} color="#686869" style={{ flexShrink: 0 }} />
        </button>

        <div className="figma-header-actions" style={{ flexShrink: 0, display: 'flex', alignItems: 'center', justifySelf: 'end' }}>
          <button
            type="button"
            className="figma-icon-btn"
            aria-label="Notifications"
            onClick={onOpenNotifications}
          >
            <Bell size={20} strokeWidth={2} />
            {unreadCount > 0 && (
              <span className="figma-bell-badge">
                {unreadCount > 99 ? '99+' : unreadCount}
              </span>
            )}
          </button>
        </div>
      </header>

      {/* Main Content Area */}
      <main
        style={{
          flex: 1,
          display: 'flex',
          flexDirection: 'column',
          minHeight: 0,
          minWidth: 0,
          width: '100%',
          boxSizing: 'border-box',
        }}
      >
        {children}
      </main>

      {/* Bottom Tab Navigation Dock: Home, Projects, Meetings */}
      <nav
        className="figma-bottom-dock"
        aria-label="Primary Mobile Navigation"
        style={{ boxSizing: 'border-box' }}
      >
        <button
          type="button"
          className={`figma-dock-tab ${activeTab === 'home' && !isInsideModule ? 'active' : ''}`}
          aria-current={activeTab === 'home' && !isInsideModule ? 'page' : undefined}
          onClick={handleGoHome}
        >
          <Home size={20} strokeWidth={activeTab === 'home' && !isInsideModule ? 2.5 : 2} />
          <span style={{ whiteSpace: 'nowrap' }}>Home</span>
        </button>

        <button
          type="button"
          className={`figma-dock-tab ${activeTab === 'projects' ? 'active' : ''}`}
          aria-current={activeTab === 'projects' ? 'page' : undefined}
          onClick={() => onTabChange('projects')}
        >
          <FolderKanban size={20} strokeWidth={activeTab === 'projects' ? 2.5 : 2} />
          <span style={{ whiteSpace: 'nowrap' }}>Projects</span>
        </button>

        {canAccessMeetings && (
          <button
            type="button"
            className={`figma-dock-tab ${activeTab === 'meetings' ? 'active' : ''}`}
            aria-current={activeTab === 'meetings' ? 'page' : undefined}
            onClick={() => onTabChange('meetings')}
          >
            <CalendarDays size={20} strokeWidth={activeTab === 'meetings' ? 2.5 : 2} />
            <span style={{ whiteSpace: 'nowrap' }}>Meetings</span>
          </button>
        )}
      </nav>

      <ProfileSlidebar
        isOpen={slidebarOpen}
        onClose={closeSlidebar}
        user={user}
        isMobile
        onNavigate={(target) => onTabChange(target)}
        onOpenProfile={() => {
          if (onOpenProfile) onOpenProfile();
          else onTabChange('profile');
        }}
        onChangePassword={onChangePassword}
        onContactSupport={onContactSupport || (() => onTabChange('support'))}
        onDeleteAccount={onDeleteAccount}
        onLogout={onLogout}
      />
    </div>
  );
};
