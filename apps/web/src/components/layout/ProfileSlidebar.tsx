import React, { useState, useEffect } from 'react';
import {
  X,
  User as UserIcon,
  KeyRound,
  Settings,
  Users,
  Headphones,
  Info,
  LogOut,
  Trash2,
  ChevronRight,
  AlertTriangle,
  Activity,
  Smartphone,
} from 'lucide-react';
import { UserRole } from '../../context/AuthContext';

export interface ProfileSlidebarProps {
  isOpen: boolean;
  onClose: () => void;
  user: {
    fullName: string;
    role: UserRole;
    email?: string;
    username?: string;
  };
  onNavigate?: (target: string, subTab?: string) => void;
  onOpenProfile?: () => void;
  onChangePassword?: () => void;
  onContactSupport?: () => void;
  onDeleteAccount?: () => Promise<void> | void;
  onLogout?: () => void;
  isMobile?: boolean;
}

function formatRoleLabel(role: UserRole): string {
  switch (role) {
    case 'ADMIN':
      return 'Studio Administrator';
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

export const ProfileSlidebar: React.FC<ProfileSlidebarProps> = ({
  isOpen,
  onClose,
  user,
  onNavigate,
  onOpenProfile,
  onChangePassword,
  onContactSupport,
  onDeleteAccount,
  onLogout,
  isMobile = false,
}) => {
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [isDeleting, setIsDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);

  useEffect(() => {
    if (!isOpen) {
      setConfirmDelete(false);
      setIsDeleting(false);
      setDeleteError(null);
      return;
    }
    const handleEscape = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    document.addEventListener('keydown', handleEscape);
    return () => document.removeEventListener('keydown', handleEscape);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  const isAdmin = user.role === 'ADMIN';
  const canSelfDelete = user.role === 'STAFF' || user.role === 'CLIENT_LEADER' || user.role === 'CLIENT_VIEWER';

  const handleConfirmSelfDelete = async () => {
    if (!onDeleteAccount) return;
    setIsDeleting(true);
    setDeleteError(null);
    try {
      await onDeleteAccount();
      onClose();
    } catch (err: any) {
      setDeleteError(err?.message || 'Unable to delete account. Please try again.');
      setIsDeleting(false);
    }
  };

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
      data-testid="profile-slidebar-overlay"
    >
      <aside
        role="dialog"
        aria-modal="true"
        aria-label="Profile & Account Menu"
        data-testid="profile-slidebar"
        onClick={(e) => e.stopPropagation()}
        style={{
          width: isMobile ? '86vw' : '360px',
          maxWidth: '380px',
          height: '100%',
          backgroundColor: '#FFFFFF',
          boxShadow: '-12px 0 36px rgba(12, 12, 13, 0.16)',
          display: 'flex',
          flexDirection: 'column',
          boxSizing: 'border-box',
          overflowY: 'auto',
        }}
      >
        {/* Header */}
        <div
          style={{
            padding: '20px 20px 16px',
            borderBottom: '1px solid #F0ECE6',
            display: 'flex',
            alignItems: 'flex-start',
            justifyContent: 'space-between',
            gap: '12px',
            backgroundColor: '#FAF8F5',
          }}
        >
          <div style={{ minWidth: 0 }}>
            <div
              style={{
                fontSize: '18px',
                fontWeight: 700,
                color: '#0C0C0D',
                wordBreak: 'break-word',
              }}
            >
              {user.fullName}
            </div>
            <div
              style={{
                fontSize: '12.5px',
                fontWeight: 600,
                color: '#9E743F',
                marginTop: '3px',
              }}
            >
              {formatRoleLabel(user.role)}
            </div>
            {(user.email || user.username) && (
              <div
                style={{
                  fontSize: '12px',
                  color: '#686869',
                  marginTop: '2px',
                  wordBreak: 'break-all',
                }}
              >
                {user.email || `@${user.username}`}
              </div>
            )}
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close profile slidebar"
            style={{
              width: '34px',
              height: '34px',
              borderRadius: '10px',
              border: '1px solid #E8E3DC',
              backgroundColor: '#FFFFFF',
              color: '#352618',
              display: 'inline-flex',
              alignItems: 'center',
              justifyContent: 'center',
              cursor: 'pointer',
              flexShrink: 0,
            }}
          >
            <X size={18} />
          </button>
        </div>

        {/* Navigation & Actions */}
        <div style={{ flex: 1, padding: '14px 14px 20px', display: 'flex', flexDirection: 'column', gap: '6px' }}>
          {onOpenProfile && (
            <SlidebarItem
              icon={<UserIcon size={17} />}
              label="My Profile"
              onClick={() => {
                onClose();
                onOpenProfile();
              }}
              testId="slidebar-profile-btn"
            />
          )}

          {onChangePassword && (
            <SlidebarItem
              icon={<KeyRound size={17} />}
              label="Change Password"
              onClick={() => {
                onClose();
                onChangePassword();
              }}
              testId="slidebar-change-password-btn"
            />
          )}

          {isAdmin && onNavigate && (
            <>
              <div style={{ height: '1px', backgroundColor: '#F0ECE6', margin: '6px 4px' }} />
              <div
                style={{
                  fontSize: '11px',
                  fontWeight: 700,
                  textTransform: 'uppercase',
                  letterSpacing: '0.6px',
                  color: '#86868B',
                  padding: '4px 10px 2px',
                }}
              >
                Governance &amp; Admin
              </div>
              <SlidebarItem
                icon={<Users size={17} />}
                label="User Management"
                onClick={() => {
                  onClose();
                  onNavigate(isMobile ? 'userManagement' : 'settings', 'users');
                }}
                testId="slidebar-users-btn"
              />
              <SlidebarItem
                icon={<Settings size={17} />}
                label="Settings & Audit"
                onClick={() => {
                  onClose();
                  onNavigate('settings', 'studio');
                }}
                testId="slidebar-settings-btn"
              />
              {isMobile && (
                <>
                  <SlidebarItem
                    icon={<Smartphone size={17} />}
                    label="Device Approvals"
                    onClick={() => {
                      onClose();
                      onNavigate('devices');
                    }}
                    testId="slidebar-devices-btn"
                  />
                  <SlidebarItem
                    icon={<Activity size={17} />}
                    label="Activity Log"
                    onClick={() => {
                      onClose();
                      onNavigate('activity');
                    }}
                    testId="slidebar-activity-btn"
                  />
                </>
              )}
            </>
          )}

          <div style={{ height: '1px', backgroundColor: '#F0ECE6', margin: '6px 4px' }} />

          {onContactSupport && (
            <SlidebarItem
              icon={<Headphones size={17} />}
              label="Help & Support"
              onClick={() => {
                onClose();
                onContactSupport();
              }}
              testId="slidebar-support-btn"
            />
          )}

          {isMobile && onNavigate && (
            <SlidebarItem
              icon={<Info size={17} />}
              label="About App"
              onClick={() => {
                onClose();
                onNavigate('about');
              }}
              testId="slidebar-about-btn"
            />
          )}

          {canSelfDelete && onDeleteAccount && (
            <div style={{ marginTop: '6px' }}>
              {!confirmDelete ? (
                <SlidebarItem
                  icon={<Trash2 size={17} />}
                  label="Delete My Account"
                  danger
                  onClick={() => setConfirmDelete(true)}
                  testId="slidebar-delete-account-btn"
                />
              ) : (
                <div
                  style={{
                    padding: '12px',
                    borderRadius: '12px',
                    backgroundColor: '#FEF3F2',
                    border: '1px solid #FECDCA',
                    display: 'flex',
                    flexDirection: 'column',
                    gap: '10px',
                  }}
                >
                  <div style={{ display: 'flex', alignItems: 'flex-start', gap: '8px', color: '#B42318' }}>
                    <AlertTriangle size={17} style={{ flexShrink: 0, marginTop: '2px' }} />
                    <div style={{ fontSize: '12.5px', lineHeight: 1.45 }}>
                      <strong>Delete your account?</strong>
                      <div style={{ marginTop: '2px', color: '#7A271A' }}>
                        Your login access will be permanently disabled while preserving studio project &amp; attendance history.
                      </div>
                    </div>
                  </div>
                  {deleteError && (
                    <div style={{ fontSize: '12px', color: '#B42318', fontWeight: 600 }}>{deleteError}</div>
                  )}
                  <div style={{ display: 'flex', gap: '8px' }}>
                    <button
                      type="button"
                      disabled={isDeleting}
                      onClick={() => setConfirmDelete(false)}
                      style={{
                        flex: 1,
                        padding: '8px 10px',
                        borderRadius: '8px',
                        border: '1px solid #D0D5DD',
                        backgroundColor: '#FFFFFF',
                        color: '#344054',
                        fontSize: '12.5px',
                        fontWeight: 600,
                        cursor: 'pointer',
                      }}
                    >
                      Cancel
                    </button>
                    <button
                      type="button"
                      disabled={isDeleting}
                      onClick={handleConfirmSelfDelete}
                      data-testid="slidebar-confirm-delete-btn"
                      style={{
                        flex: 1,
                        padding: '8px 10px',
                        borderRadius: '8px',
                        border: 'none',
                        backgroundColor: '#D92D20',
                        color: '#FFFFFF',
                        fontSize: '12.5px',
                        fontWeight: 600,
                        cursor: isDeleting ? 'not-allowed' : 'pointer',
                        opacity: isDeleting ? 0.7 : 1,
                      }}
                    >
                      {isDeleting ? 'Deleting...' : 'Confirm Delete'}
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}
        </div>

        {/* Footer Sign Out */}
        {onLogout && (
          <div style={{ padding: '14px', borderTop: '1px solid #F0ECE6' }}>
            <button
              type="button"
              onClick={() => {
                onClose();
                onLogout();
              }}
              data-testid="slidebar-logout-btn"
              style={{
                width: '100%',
                padding: '11px 14px',
                borderRadius: '10px',
                border: '1px solid #FECDCA',
                backgroundColor: '#FEF3F2',
                color: '#B42318',
                fontSize: '13.5px',
                fontWeight: 600,
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                gap: '8px',
                cursor: 'pointer',
              }}
            >
              <LogOut size={16} />
              <span>Sign Out</span>
            </button>
          </div>
        )}
      </aside>
    </div>
  );
};

interface SlidebarItemProps {
  icon: React.ReactNode;
  label: string;
  onClick: () => void;
  danger?: boolean;
  testId?: string;
}

const SlidebarItem: React.FC<SlidebarItemProps> = ({ icon, label, onClick, danger, testId }) => (
  <button
    type="button"
    onClick={onClick}
    data-testid={testId}
    style={{
      width: '100%',
      padding: '11px 12px',
      borderRadius: '10px',
      border: 'none',
      backgroundColor: 'transparent',
      color: danger ? '#B42318' : '#1E1E1F',
      fontSize: '13.5px',
      fontWeight: 600,
      display: 'flex',
      alignItems: 'center',
      justifyContent: 'space-between',
      cursor: 'pointer',
      transition: 'background-color 0.15s ease',
    }}
    onMouseEnter={(e) => {
      e.currentTarget.style.backgroundColor = danger ? '#FEF3F2' : '#F7F4EF';
    }}
    onMouseLeave={(e) => {
      e.currentTarget.style.backgroundColor = 'transparent';
    }}
  >
    <span style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
      <span style={{ color: danger ? '#B42318' : '#9E743F', display: 'inline-flex' }}>{icon}</span>
      <span>{label}</span>
    </span>
    <ChevronRight size={15} style={{ opacity: 0.45 }} />
  </button>
);
