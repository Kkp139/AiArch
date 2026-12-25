import React, { useEffect, useState } from 'react';
import {
  Bell,
  ArrowLeft,
  ChevronDown,
} from 'lucide-react';
import { UserRole } from '../../context/AuthContext';
import { formatUserRoleLabel } from '../../utils/roleLabels';
import { ProfileSlidebar } from '../layout/ProfileSlidebar';
import './mobile.css';

export interface MobileShellUser {
  id?: string;
  fullName: string;
  username?: string;
  role: UserRole;
  avatarUrl?: string | null;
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

function getRoleSubtitle(role: string): string {
  switch (role) {
    case 'ADMIN':
      return 'Principal Admin';
    case 'STAFF':
      return 'Studio Staff';
    case 'CLIENT_LEADER':
      return 'Client Leader';
    case 'CLIENT_VIEWER':
      return 'Client Viewer';
    case 'AGENCY':
      return 'Agency';
    default:
      return formatUserRoleLabel(role) || role;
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
  const [avatarImgError, setAvatarImgError] = useState(false);
  useEffect(() => {
    setAvatarImgError(false);
  }, [user.avatarUrl]);
  const slidebarOpen = isProfileSlidebarOpen !== undefined ? isProfileSlidebarOpen : internalSlidebarOpen;
  const openSlidebar = () => {
    if (onOpenProfileSlidebar) onOpenProfileSlidebar();
    else setInternalSlidebarOpen(true);
  };
  const closeSlidebar = () => {
    if (onCloseProfileSlidebar) onCloseProfileSlidebar();
    else setInternalSlidebarOpen(false);
  };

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
        </div>

        {/* Center: Floating Profile Pill (Figma 01.01 / Home) */}
        <button
          type="button"
          onClick={openSlidebar}
          aria-label="Open Profile Menu"
          data-testid="mobile-topbar-user-name-btn"
          style={{
            justifySelf: 'center',
            display: 'inline-flex',
            alignItems: 'center',
            gap: '7px',
            padding: '4px 10px 4px 4px',
            borderRadius: '999px',
            border: '1px solid #FFFFFF',
            backgroundColor: '#FFFFFF',
            color: '#1D1D1F',
            fontSize: '13px',
            fontWeight: 600,
            cursor: 'pointer',
            maxWidth: '175px',
            boxShadow: '0 2px 8px rgba(29, 29, 31, 0.05)',
          }}
        >
          <span
            aria-hidden="true"
            style={{
              width: '28px',
              height: '28px',
              borderRadius: '50%',
              backgroundColor: '#F9F4EF',
              border: '1px solid #EBDECC',
              color: '#503E26',
              fontSize: '11px',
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
