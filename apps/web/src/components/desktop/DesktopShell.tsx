import React, { useState } from 'react';
import { X, Headphones, Mail, Phone, CheckCircle2, Info, ShieldCheck, Download } from 'lucide-react';
import { UserRole } from '../../context/AuthContext';
import { InAppNotificationItem } from '../layout/Shell';
import { ProfileSlidebar } from '../layout/ProfileSlidebar';
import { usePwaInstall } from '../../pwa/usePwaInstall';
import { DesktopTopNav } from './DesktopTopNav';
import './desktop.css';

export interface DesktopShellProps {
  user: {
    fullName: string;
    role: UserRole;
    showPricing?: boolean;
    allowMeetings?: boolean;
    email?: string;
    username?: string;
    avatarUrl?: string | null;
  };
  activeModule?: string;
  onSelectModule?: (moduleId: string, subTab?: string) => void;
  onLogout?: () => void;
  onChangePassword?: () => void;
  notifications?: InAppNotificationItem[];
  unreadCount?: number;
  onMarkAllNotificationsRead?: () => void;
  onNotificationClick?: (notif: InAppNotificationItem) => void;
  searchValue?: string;
  onSearchChange?: (val: string) => void;
  onOpenNotifications?: () => void;
  onContactSupport?: () => void;
  onDeleteAccount?: () => Promise<void> | void;
  isProfileSlidebarOpen?: boolean;
  onOpenProfileSlidebar?: () => void;
  onCloseProfileSlidebar?: () => void;
  studioName?: string;
  children: React.ReactNode;
}

export const DesktopShell: React.FC<DesktopShellProps> = ({
  user,
  activeModule = 'dashboard',
  onSelectModule,
  onLogout,
  onChangePassword,
  notifications = [],
  unreadCount,
  onMarkAllNotificationsRead,
  onNotificationClick,
  searchValue = '',
  onSearchChange,
  onOpenNotifications,
  onContactSupport,
  onDeleteAccount,
  isProfileSlidebarOpen,
  onOpenProfileSlidebar,
  onCloseProfileSlidebar,
  studioName = 'A&F Design',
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

  const [isSupportOpen, setIsSupportOpen] = useState(false);
  const [isAboutOpen, setIsAboutOpen] = useState(false);
  const { canShowInstallButton, triggerInstall } = usePwaInstall();
  const [supportSubject, setSupportSubject] = useState('');
  const [supportMessage, setSupportMessage] = useState('');
  const [supportSubmitted, setSupportSubmitted] = useState(false);

  const handleOpenSupport = () => {
    if (onContactSupport) {
      onContactSupport();
    } else {
      setSupportSubmitted(false);
      setIsSupportOpen(true);
    }
  };

  const handleSupportSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!supportSubject.trim() || !supportMessage.trim()) return;
    setSupportSubmitted(true);
    setSupportSubject('');
    setSupportMessage('');
  };

  return (
    <div className="desktop-shell-root" data-testid="desktop-shell-root">
      <div className="desktop-main-wrapper" data-testid="desktop-main-wrapper" style={{ width: '100%' }}>
        <DesktopTopNav
          user={user}
          notifications={notifications}
          unreadCount={unreadCount}
          searchValue={searchValue}
          onSearchChange={onSearchChange}
          onOpenNotifications={onOpenNotifications}
          onMarkAllNotificationsRead={onMarkAllNotificationsRead}
          onNotificationClick={onNotificationClick}
          onNavigateModule={(mod, subTab) => onSelectModule?.(mod, subTab)}
          activeModule={activeModule}
          onBackToDashboard={() => onSelectModule?.('dashboard')}
          onOpenProfileSlidebar={openSlidebar}
          onChangePassword={onChangePassword}
          onLogout={onLogout}
        />

        <main className="desktop-viewport" data-testid="desktop-viewport">
          <div className="desktop-canvas-container" data-testid="desktop-canvas-container">
            {activeModule !== 'dashboard' && (
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: '8px',
                  marginBottom: '10px',
                  fontSize: '12.5px',
                  color: '#686869',
                }}
              >
                <button
                  type="button"
                  onClick={() => {
                    const hasAppHistory =
                      typeof window !== 'undefined' &&
                      window.history.length > 1 &&
                      Boolean((window.history.state as { __pronexNav?: boolean } | null)?.__pronexNav);
                    if (hasAppHistory) {
                      window.history.back();
                    } else {
                      onSelectModule?.('dashboard');
                    }
                  }}
                  onMouseEnter={(e) => {
                    e.currentTarget.style.background = '#F4EFEA';
                  }}
                  onMouseLeave={(e) => {
                    e.currentTarget.style.background = 'transparent';
                  }}
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '4px',
                    background: 'transparent',
                    border: 'none',
                    borderRadius: '8px',
                    padding: '4px 8px',
                    color: '#695132',
                    fontWeight: 600,
                    fontSize: '12.5px',
                    cursor: 'pointer',
                    transition: 'background 0.15s ease',
                  }}
                >
                  ‹ Back
                </button>
                <span style={{ color: '#C4C4C8' }}>•</span>
                <button
                  type="button"
                  onClick={() => onSelectModule?.('dashboard')}
                  style={{
                    background: 'none',
                    border: 'none',
                    padding: 0,
                    color: '#686869',
                    fontWeight: 500,
                    fontSize: '12.5px',
                    cursor: 'pointer',
                  }}
                >
                  Home
                </button>
                <span>›</span>
                <span style={{ color: '#1D1D1F', fontWeight: 600, textTransform: 'capitalize' }}>
                  {activeModule.replace(/-/g, ' ')}
                </span>
              </div>
            )}
            {children}
          </div>
        </main>
      </div>

      <ProfileSlidebar
        isOpen={slidebarOpen}
        onClose={closeSlidebar}
        user={user}
        onNavigate={(mod, subTab) => onSelectModule?.(mod, subTab)}
        onOpenProfile={() => onSelectModule?.('profile')}
        onOpenAbout={() => setIsAboutOpen(true)}
        onChangePassword={onChangePassword}
        onContactSupport={handleOpenSupport}
        onDeleteAccount={onDeleteAccount}
        onLogout={onLogout}
      />

      {/* Studio Support & Help Dialog */}
      {isSupportOpen && (
        <div
          className="desk-modal-overlay"
          onClick={() => setIsSupportOpen(false)}
          data-testid="desktop-support-modal"
        >
          <div className="desk-modal-dialog" onClick={(e) => e.stopPropagation()}>
            <div className="desk-modal-header">
              <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                <div className="desk-soft-icon-box" style={{ width: '38px', height: '38px' }}>
                  <Headphones size={18} />
                </div>
                <div>
                  <h2 className="desk-modal-title">{studioName} Studio Support</h2>
                  <div style={{ fontSize: '12px', color: 'var(--desk-text-secondary)' }}>
                    Direct architectural desk assistance & troubleshooting
                  </div>
                </div>
              </div>
              <button
                type="button"
                className="desk-btn-close"
                onClick={() => setIsSupportOpen(false)}
                aria-label="Close support dialog"
              >
                <X size={18} />
              </button>
            </div>

            <div className="desk-modal-body">
              <div
                style={{
                  display: 'grid',
                  gridTemplateColumns: '1fr 1fr',
                  gap: '10px',
                  padding: '12px',
                  borderRadius: '12px',
                  background: 'var(--desk-gold-soft)',
                  border: '1px solid var(--desk-gold-border)',
                  fontSize: '12.5px',
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                  <Mail size={15} color="#BF935A" />
                  <span>studio@afdesign.in</span>
                </div>
                <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                  <Phone size={15} color="#BF935A" />
                  <span>Mon–Sat • 10:00–19:30 IST</span>
                </div>
              </div>

              {supportSubmitted ? (
                <div className="desk-banner success" style={{ marginBottom: 0 }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                    <CheckCircle2 size={18} />
                    <span>
                      Support message logged for studio administration. We will respond shortly.
                    </span>
                  </div>
                </div>
              ) : (
                <form id="support-request-form" onSubmit={handleSupportSubmit} style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
                  <div className="desk-form-group">
                    <label>Subject</label>
                    <input
                      type="text"
                      className="desk-form-input"
                      placeholder="e.g. Vault drawing access or meeting slot help"
                      value={supportSubject}
                      onChange={(e) => setSupportSubject(e.target.value)}
                      required
                    />
                  </div>
                  <div className="desk-form-group">
                    <label>Message</label>
                    <textarea
                      className="desk-form-textarea"
                      rows={4}
                      placeholder="Describe how the studio team can assist you..."
                      value={supportMessage}
                      onChange={(e) => setSupportMessage(e.target.value)}
                      required
                    />
                  </div>
                </form>
              )}
            </div>

            <div className="desk-modal-footer">
              <button
                type="button"
                className="desk-btn desk-btn-secondary"
                onClick={() => setIsSupportOpen(false)}
              >
                Close
              </button>
              {!supportSubmitted && (
                <button
                  type="submit"
                  form="support-request-form"
                  className="desk-btn desk-btn-gold"
                >
                  Send Support Request
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      {/* About App Dialog */}
      {isAboutOpen && (
        <div
          className="desk-modal-overlay"
          onClick={() => setIsAboutOpen(false)}
          data-testid="desktop-about-modal"
        >
          <div className="desk-modal-dialog" onClick={(e) => e.stopPropagation()}>
            <div className="desk-modal-header">
              <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                <div className="desk-soft-icon-box" style={{ width: '38px', height: '38px' }}>
                  <Info size={18} />
                </div>
                <div>
                  <h2 className="desk-modal-title">{studioName} Studio Portal</h2>
                  <div style={{ fontSize: '12px', color: 'var(--desk-text-secondary)' }}>
                    Architecture &amp; Interior Studio Collaboration Workspace
                  </div>
                </div>
              </div>
              <button
                type="button"
                className="desk-btn-close"
                onClick={() => setIsAboutOpen(false)}
                aria-label="Close about dialog"
              >
                <X size={18} />
              </button>
            </div>

            <div className="desk-modal-body" style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: '12px',
                  padding: '12px 14px',
                  borderRadius: '12px',
                  background: '#FAF8F5',
                  border: '1px solid #EFECE6',
                }}
              >
                <img src="/favicon.svg" alt={studioName} style={{ width: '36px', height: '32px', borderRadius: '8px' }} />
                <div>
                  <div style={{ fontSize: '14px', fontWeight: 700, color: '#0C0C0D' }}>
                    {studioName} Portal • v2.4.0
                  </div>
                  <div style={{ fontSize: '12px', color: '#686869' }}>
                    Unified Desktop, Tablet &amp; Mobile Progressive Web App
                  </div>
                </div>
              </div>

              <div style={{ display: 'flex', alignItems: 'center', gap: '8px', fontSize: '12.5px', color: '#4B5563' }}>
                <ShieldCheck size={16} color="#BF935A" />
                <span>End-to-end role-based blueprint vault, approvals &amp; project tracking.</span>
              </div>
            </div>

            <div className="desk-modal-footer">
              {canShowInstallButton && (
                <button
                  type="button"
                  className="desk-btn desk-btn-gold"
                  onClick={() => {
                    setIsAboutOpen(false);
                    triggerInstall();
                  }}
                  style={{ display: 'inline-flex', alignItems: 'center', gap: '6px' }}
                >
                  <Download size={14} />
                  <span>Install App</span>
                </button>
              )}
              <button
                type="button"
                className="desk-btn desk-btn-secondary"
                onClick={() => setIsAboutOpen(false)}
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
