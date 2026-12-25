import React, { useState, useEffect, useCallback, useRef } from 'react';
import './auth.css';
import { EditorialPanel } from './EditorialPanel';
import { SignInForm } from './SignInForm';
import { useAuth } from '../../context/AuthContext';
import { formatUserRoleLabel, isClientViewerLikeRole } from '../../utils/roleLabels';
import { useResponsive } from '../../hooks/useResponsive';
import { usePwaInstall } from '../../pwa/usePwaInstall';
import {
  ArrowRight,
  ChevronLeft,
  X,
  ShieldCheck,
  Headphones,
  Users,
  Download,
  Camera,
  Loader2,
  CheckCircle2,
  RefreshCw,
} from 'lucide-react';

type AuthStep = 'SIGN_IN' | 'DEVICE_CONFIRM' | 'DEVICE_WAITING';
type MobileEntryView = 'SPLASH' | 'WELCOME' | 'FORM';
type InfoModalTopic = 'help' | 'privacy' | 'team' | null;

interface DeviceApprovalPreview {
  id: string;
  username: string;
  fullName: string;
  mobile?: string | null;
  role: string;
  avatarUrl?: string | null;
  projects?: Array<{ id: string; projectCode: string; name: string }>;
}

function getInitials(name?: string): string {
  const parts = (name || '').trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return '';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

function getOrCreateDeviceFingerprint(): string {
  const key = 'ab_device_fp_v1';
  try {
    const existing = window.localStorage.getItem(key);
    if (existing && existing.length >= 8) return existing;
    const generated =
      typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
        ? crypto.randomUUID()
        : `fp_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;
    window.localStorage.setItem(key, generated);
    return generated;
  } catch {
    return `fp_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;
  }
}

function detectDeviceMetadata(): { deviceName: string; deviceType: string; os: string } {
  const ua = typeof navigator !== 'undefined' ? navigator.userAgent || '' : '';
  let os = 'Web Browser';
  let deviceType = 'DESKTOP';
  if (/android/i.test(ua)) {
    os = 'Android';
    deviceType = 'MOBILE';
  } else if (/iphone|ipad|ipod/i.test(ua)) {
    os = 'iOS';
    deviceType = 'MOBILE';
  } else if (/windows/i.test(ua)) {
    os = 'Windows';
  } else if (/mac os x|macintosh/i.test(ua)) {
    os = 'macOS';
  } else if (/linux/i.test(ua)) {
    os = 'Linux';
  }
  const browser = /edg\//i.test(ua)
    ? 'Edge'
    : /chrome/i.test(ua)
      ? 'Chrome'
      : /safari/i.test(ua)
        ? 'Safari'
        : /firefox/i.test(ua)
          ? 'Firefox'
          : 'Browser';
  return {
    deviceName: `${browser} on ${os}`,
    deviceType,
    os,
  };
}

const INFO_MODAL_CONTENT: Record<Exclude<InfoModalTopic, null>, { title: string; body: string }> = {
  help: {
    title: 'A&F Design Workspace Support',
    body: 'Need assistance accessing your studio account or invitation? Reach A&F Design support at studio@afdesign.in or contact your project coordinator.',
  },
  privacy: {
    title: 'Studio Data & Privacy Policy',
    body: 'All A&F Design architectural drawings, CAD blueprints, and project communications are encrypted and strictly isolated by project and role permissions.',
  },
  team: {
    title: 'Contact Your Project Team',
    body: 'If your setup invitation expired or you need assistance with your account, ask your Studio Administrator to re-issue a secure access link.',
  },
};

export const LoginPage: React.FC = () => {
  const { login } = useAuth();
  const { isMobile } = useResponsive();
  const { canShowInstallButton, triggerInstall } = usePwaInstall();

  const [step, setStep] = useState<AuthStep>('SIGN_IN');
  const [mobileEntry, setMobileEntry] = useState<MobileEntryView>(() => {
    if (typeof window === 'undefined') return 'WELCOME';
    try {
      const prefersReduced =
        typeof window.matchMedia === 'function' &&
        window.matchMedia('(prefers-reduced-motion: reduce)').matches;
      const seen = window.sessionStorage.getItem('af_splash_seen_v1');
      if (seen || prefersReduced) return 'WELCOME';
      return 'SPLASH';
    } catch {
      return 'WELCOME';
    }
  });
  const [approvalChallengeToken, setApprovalChallengeToken] = useState('');
  const [userPreview, setUserPreview] = useState<DeviceApprovalPreview | null>(null);
  const [deviceBusy, setDeviceBusy] = useState(false);
  const [deviceError, setDeviceError] = useState<string | null>(null);
  const [deviceApprovedSuccess, setDeviceApprovedSuccess] = useState(false);
  const [avatarUploading, setAvatarUploading] = useState(false);
  const [avatarError, setAvatarError] = useState<string | null>(null);
  const avatarInputRef = useRef<HTMLInputElement | null>(null);
  const [infoModal, setInfoModal] = useState<InfoModalTopic>(null);
  const lastFocusRef = useRef<HTMLElement | null>(null);
  const loginTimerRef = useRef<number | null>(null);

  const openInfoModal = useCallback((topic: Exclude<InfoModalTopic, null>) => {
    lastFocusRef.current = document.activeElement as HTMLElement | null;
    setInfoModal(topic);
  }, []);

  const closeInfoModal = useCallback(() => {
    setInfoModal(null);
    const el = lastFocusRef.current;
    lastFocusRef.current = null;
    if (el && typeof el.focus === 'function') {
      window.setTimeout(() => el.focus(), 0);
    }
  }, []);

  useEffect(() => {
    return () => {
      if (loginTimerRef.current !== null) {
        window.clearTimeout(loginTimerRef.current);
      }
    };
  }, []);

  useEffect(() => {
    if (!infoModal) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') closeInfoModal();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [infoModal, closeInfoModal]);

  useEffect(() => {
    if (typeof window !== 'undefined' && window.location.pathname === '/setup-password') {
      window.history.replaceState({}, '', '/');
    }
  }, []);

  // Auto-advance Mobile Brand Splash (`06.01 / Welcome` -> `06.02 / Brand splash` -> `06.02 / Welcome`)
  useEffect(() => {
    if (!isMobile || mobileEntry !== 'SPLASH') return;
    const timer = window.setTimeout(() => {
      try {
        window.sessionStorage.setItem('af_splash_seen_v1', '1');
      } catch {
        // ignore storage errors
      }
      setMobileEntry('WELCOME');
    }, 900);
    return () => window.clearTimeout(timer);
  }, [isMobile, mobileEntry]);

  const handleSignInSuccess = (data: {
    requireDeviceApproval?: boolean;
    approvalChallengeToken?: string;
    userPreview?: DeviceApprovalPreview;
    token?: string;
    user?: any;
  }) => {
    if (data.requireDeviceApproval && data.approvalChallengeToken && data.userPreview) {
      setApprovalChallengeToken(data.approvalChallengeToken);
      setUserPreview(data.userPreview);
      setDeviceError(null);
      setDeviceApprovedSuccess(false);
      setStep('DEVICE_CONFIRM');
      if (isMobile) setMobileEntry('FORM');
      return;
    }
    if (data.token && data.user) {
      login(data.user, data.token);
    }
  };

  const handleRequestDeviceApproval = async () => {
    if (!approvalChallengeToken || deviceBusy) return;
    setDeviceBusy(true);
    setDeviceError(null);
    try {
      const fingerprint = getOrCreateDeviceFingerprint();
      const meta = detectDeviceMetadata();
      const res = await fetch('/api/auth/devices/request-approval', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          approvalChallengeToken,
          deviceName: meta.deviceName,
          deviceType: meta.deviceType,
          os: meta.os,
          fingerprint,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setDeviceError(data.error || 'Unable to submit device approval request.');
        return;
      }
      setStep('DEVICE_WAITING');
    } catch {
      setDeviceError('Network error submitting device approval request.');
    } finally {
      setDeviceBusy(false);
    }
  };

  const pollApprovalStatus = useCallback(async () => {
    if (!approvalChallengeToken || step !== 'DEVICE_WAITING' || deviceApprovedSuccess || deviceError) return;
    try {
      const fingerprint = getOrCreateDeviceFingerprint();
      const res = await fetch('/api/auth/devices/poll-approval', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ approvalChallengeToken, fingerprint }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setDeviceError(data.error || 'Approval session expired. Please sign in again.');
        return;
      }
      if (data.status === 'REVOKED') {
        setDeviceError(data.error || 'Your device approval request was declined by Administrator.');
        return;
      }
      if (data.status === 'TRUSTED' && data.token && data.user) {
        setDeviceApprovedSuccess(true);
        if (loginTimerRef.current !== null) {
          window.clearTimeout(loginTimerRef.current);
        }
        loginTimerRef.current = window.setTimeout(() => {
          loginTimerRef.current = null;
          login(data.user, data.token);
        }, 600);
      }
    } catch {
      // silent retry on transient poll error
    }
  }, [approvalChallengeToken, step, deviceApprovedSuccess, deviceError, login]);

  useEffect(() => {
    if (step !== 'DEVICE_WAITING' || deviceApprovedSuccess || deviceError) return;
    const timer = window.setInterval(() => {
      void pollApprovalStatus();
    }, 3000);
    return () => window.clearInterval(timer);
  }, [step, deviceApprovedSuccess, deviceError, pollApprovalStatus]);

  const handleAvatarFileSelected = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || !approvalChallengeToken) return;
    setAvatarError(null);

    if (!['image/png', 'image/jpeg', 'image/webp'].includes(file.type)) {
      setAvatarError('Only PNG, JPG, or WEBP photos are allowed.');
      return;
    }
    if (file.size === 0 || file.size > 5 * 1024 * 1024) {
      setAvatarError('Profile photo must be between 1 byte and 5 MB.');
      return;
    }

    setAvatarUploading(true);
    try {
      const contentBase64 = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result || ''));
        reader.onerror = () => reject(new Error('Failed to read image file.'));
        reader.readAsDataURL(file);
      });
      const res = await fetch('/api/auth/devices/upload-avatar', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          approvalChallengeToken,
          mimeType: file.type,
          contentBase64,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setAvatarError(data.error || 'Failed to upload profile photo.');
        return;
      }
      setUserPreview((prev) => (prev ? { ...prev, avatarUrl: data.avatarUrl } : prev));
    } catch {
      setAvatarError('Unable to upload profile photo. Please try again.');
    } finally {
      setAvatarUploading(false);
    }
  };

  const resetToSignIn = () => {
    if (loginTimerRef.current !== null) {
      window.clearTimeout(loginTimerRef.current);
      loginTimerRef.current = null;
    }
    setStep('SIGN_IN');
    setApprovalChallengeToken('');
    setUserPreview(null);
    setDeviceError(null);
    setDeviceApprovedSuccess(false);
    setAvatarError(null);
    setAvatarUploading(false);
  };

  const renderInfoModal = () => {
    if (!infoModal) return null;
    const content = INFO_MODAL_CONTENT[infoModal];
    return (
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="auth-info-modal-title"
        className="auth-info-overlay"
        onClick={closeInfoModal}
      >
        <div className="auth-info-dialog" onClick={(e) => e.stopPropagation()}>
          <div className="auth-info-header">
            <div className="auth-info-title-row">
              {infoModal === 'privacy' ? (
                <ShieldCheck size={18} color="#886840" />
              ) : infoModal === 'team' ? (
                <Users size={18} color="#886840" />
              ) : (
                <Headphones size={18} color="#886840" />
              )}
              <h3 id="auth-info-modal-title">{content.title}</h3>
            </div>
            <button type="button" onClick={closeInfoModal} aria-label="Close dialog" className="auth-info-close">
              <X size={18} />
            </button>
          </div>
          <p className="auth-info-body">{content.body}</p>
          <button type="button" onClick={closeInfoModal} className="form-primary-btn is-ready">
            Got it
          </button>
        </div>
      </div>
    );
  };

  const renderAuthStepContent = (mobileVariant: boolean) => {
    const initials = getInitials(userPreview?.fullName);

    return (
      <>
        {step === 'SIGN_IN' && (
          <SignInForm
            heading={mobileVariant ? 'Welcome to A&F Design' : 'Sign In to Your Workspace'}
            description={
              mobileVariant
                ? 'Use the credentials provided by your project team.'
                : 'Access your projects and collaborate with your team.'
            }
            onSuccess={handleSignInSuccess}
          />
        )}

        {step === 'DEVICE_CONFIRM' && userPreview && (
          <div className="form-body-wrapper" data-testid="device-approval-confirm">
            <h2 className="form-heading">
              {mobileVariant ? 'Confirm your details' : 'Device Approval Required'}
            </h2>
            <p className="form-description">
              {mobileVariant
                ? 'Verify your registered information to continue to your workspace.'
                : 'Verify your account details below and send a device approval request to your Studio Administrator.'}
            </p>

            {deviceError && (
              <div className="form-alert-error" role="alert">
                <span>{deviceError}</span>
              </div>
            )}

            <div className="form-group">
              <label className="form-label" htmlFor="confirm-fullname">
                Full Name *
              </label>
              <input
                id="confirm-fullname"
                type="text"
                className="form-input is-filled"
                value={userPreview.fullName}
                readOnly
                style={{ backgroundColor: '#F9F8F6', color: '#0C0C0D', cursor: 'default' }}
              />
            </div>

            <div className="form-group">
              <label className="form-label" htmlFor="confirm-mobile">
                Mobile Number *
              </label>
              <input
                id="confirm-mobile"
                type="text"
                className="form-input is-filled"
                value={userPreview.mobile || '—'}
                readOnly
                style={{ backgroundColor: '#F9F8F6', color: '#0C0C0D', cursor: 'default' }}
              />
            </div>

            {/* Profile Identity Preview + Real Photo Upload (Figma 06.07 / 06.08) */}
            <div className="auth-profile-preview-row">
              <div className="auth-profile-avatar-circle" style={{ overflow: 'hidden' }}>
                {userPreview.avatarUrl ? (
                  <img
                    src={userPreview.avatarUrl}
                    alt={userPreview.fullName}
                    onError={() =>
                      setUserPreview((prev) => (prev ? { ...prev, avatarUrl: null } : prev))
                    }
                    style={{ width: '100%', height: '100%', objectFit: 'cover' }}
                  />
                ) : initials ? (
                  <span>{initials}</span>
                ) : (
                  <Camera size={22} color="#886840" />
                )}
              </div>
              <div className="auth-profile-preview-meta">
                <span className="auth-profile-preview-name">
                  Profile photo
                </span>
                <input
                  ref={avatarInputRef}
                  type="file"
                  accept="image/png,image/jpeg,image/webp"
                  style={{ display: 'none' }}
                  data-testid="confirm-avatar-file-input"
                  onChange={(e) => void handleAvatarFileSelected(e)}
                />
                <button
                  type="button"
                  disabled={avatarUploading || deviceBusy}
                  onClick={() => avatarInputRef.current?.click()}
                  data-testid="confirm-upload-photo-btn"
                  className="form-text-link is-active"
                  style={{ textAlign: 'left', fontSize: '13.5px', fontWeight: 600 }}
                >
                  {avatarUploading ? 'Uploading photo...' : userPreview.avatarUrl ? 'Change photo' : 'Upload photo'}
                </button>
                <span style={{ fontSize: '11.5px', color: '#686869', lineHeight: 1.35 }}>
                  @{userPreview.username} • {formatUserRoleLabel(userPreview.role)}
                  {(userPreview.role === 'CLIENT_LEADER' || isClientViewerLikeRole(userPreview.role)) &&
                    userPreview.projects &&
                    userPreview.projects.length > 0 &&
                    ` • ${userPreview.projects.map((p) => `${p.projectCode} — ${p.name}`).join(', ')}`}
                </span>
                {avatarError && (
                  <span role="alert" style={{ fontSize: '12px', color: '#D70015', fontWeight: 500 }}>
                    {avatarError}
                  </span>
                )}
              </div>
            </div>

            <button
              type="button"
              className="form-primary-btn is-ready"
              disabled={deviceBusy}
              onClick={() => void handleRequestDeviceApproval()}
              data-testid="send-device-approval-btn"
            >
              {deviceBusy ? (
                <>
                  <Loader2 size={18} className="animate-spin" />
                  <span>Sending Request...</span>
                </>
              ) : (
                <span>Send Device Approval Request</span>
              )}
            </button>

            <button type="button" onClick={resetToSignIn} className="auth-secondary-link-btn">
              Back to Sign In
            </button>
          </div>
        )}

        {step === 'DEVICE_WAITING' && userPreview && (
          <div className="form-body-wrapper" data-testid="device-approval-waiting">
            <div className="auth-waiting-badge-row">
              <div className={`auth-waiting-icon ${deviceApprovedSuccess ? 'is-approved' : ''}`}>
                {deviceApprovedSuccess ? (
                  <CheckCircle2 size={22} color="#138A4B" />
                ) : (
                  <Loader2 size={20} color="#886840" className="animate-spin" />
                )}
              </div>
              <h2 className="form-heading" style={{ margin: 0 }}>
                {deviceApprovedSuccess ? 'Device Approved!' : 'Waiting for Admin Approval'}
              </h2>
            </div>

            <p className="form-description">
              {deviceApprovedSuccess
                ? 'Your device is approved! Signing you in to the studio portal...'
                : `Your request has been sent to the Studio Administrator for ${userPreview.fullName} (@${userPreview.username}). Once approved, you will be logged in automatically.`}
            </p>

            {deviceError && (
              <div className="form-alert-error" role="alert">
                <span>{deviceError}</span>
              </div>
            )}

            {!deviceApprovedSuccess && (
              <button
                type="button"
                className="form-primary-btn is-ready"
                onClick={() => void pollApprovalStatus()}
                data-testid="check-approval-status-btn"
              >
                <RefreshCw size={16} />
                <span>Check Approval Status</span>
              </button>
            )}

            <button type="button" onClick={resetToSignIn} className="auth-secondary-link-btn">
              Back to Sign In
            </button>
          </div>
        )}
      </>
    );
  };

  /* Mobile Experience — Exact Final Admin Screens (06.01 -> 06.02 -> 06.03–06.08) */
  if (isMobile) {
    if (mobileEntry === 'SPLASH') {
      return (
        <button
          type="button"
          className="auth-mobile-splash"
          data-testid="mobile-auth-splash"
          aria-label="Continue to A&F Design Workspace"
          onClick={() => {
            try {
              window.sessionStorage.setItem('af_splash_seen_v1', '1');
            } catch {
              // ignore
            }
            setMobileEntry('WELCOME');
          }}
        >
          <div className="auth-mobile-splash-inner">
            <img
              src="/assets/auth/asf_logo.svg"
              alt="A&F Design"
              className="auth-mobile-splash-logo"
            />
            <span className="auth-mobile-splash-caption">ARCHITECTURE &amp; INTERIORS</span>
          </div>
        </button>
      );
    }

    if (mobileEntry === 'WELCOME' && step === 'SIGN_IN') {
      return (
        <div className="auth-mobile-canvas" data-testid="mobile-auth-welcome">
          <div className="auth-mobile-welcome-shell">
            <div className="auth-mobile-welcome-brand">
              <img src="/assets/auth/asf_logo.svg" alt="A&F Design" className="auth-mobile-welcome-logo" />
              {canShowInstallButton && (
                <button type="button" onClick={triggerInstall} className="auth-install-pill">
                  <Download size={13} color="#886840" />
                  <span>Install App</span>
                </button>
              )}
            </div>

            <div className="auth-mobile-welcome-hero">
              <img
                src="/assets/auth/editorial_courtyard_clean.png"
                alt="A&F Design Architectural Courtyard"
              />
            </div>

            <div className="auth-mobile-welcome-footer">
              <h1>Your project workspace</h1>
              <p>Access drawings, project progress and conversations with your team.</p>
              <button
                type="button"
                className="form-primary-btn is-ready"
                onClick={() => setMobileEntry('FORM')}
                data-testid="mobile-welcome-signin-btn"
              >
                <span>Sign in</span>
              </button>
              <span className="auth-mobile-welcome-hint">
                Already invited? Use your assigned credentials.
              </span>
            </div>
          </div>
          {renderInfoModal()}
        </div>
      );
    }

    return (
      <div className="auth-mobile-canvas" data-testid="mobile-auth-form-screen">
        <div className="auth-mobile-form-shell">
          <div className="auth-mobile-top-nav">
            <button
              type="button"
              className="auth-mobile-back-btn"
              aria-label="Go back"
              onClick={() => {
                if (step !== 'SIGN_IN') resetToSignIn();
                else setMobileEntry('WELCOME');
              }}
            >
              <ChevronLeft size={24} color="#686869" strokeWidth={1.8} />
            </button>
            <img src="/assets/auth/asf_logo.svg" alt="A&F Design" className="auth-mobile-nav-logo" />
          </div>

          <div className="auth-mobile-form-body">
            {renderAuthStepContent(true)}
          </div>

          <div className="auth-mobile-support-footer">
            <button
              type="button"
              className="auth-support-muted-btn"
              onClick={() => openInfoModal('team')}
            >
              Need help? Contact your project team.
            </button>
            <button
              type="button"
              className="auth-support-link-btn"
              onClick={() => openInfoModal('privacy')}
            >
              Privacy policy
            </button>
          </div>
        </div>
        {renderInfoModal()}
      </div>
    );
  }

  /* Desktop & Tablet Experience — Signature 60/40 Split harmonized with Final Admin Screens tokens */
  return (
    <div className="auth-viewport">
      <EditorialPanel />

      <div className="auth-form-col">
        <div>
          <div className="form-header-row">
            <div className="form-logo-badge">
              <img src="/assets/auth/asf_logo.svg" alt="asf design" className="form-logo-img" />
            </div>
            <div className="auth-header-right-actions">
              {canShowInstallButton && (
                <button type="button" onClick={triggerInstall} className="auth-install-pill">
                  <Download size={13} color="#886840" />
                  <span>Install App</span>
                </button>
              )}
              <button
                type="button"
                className="form-help-link"
                onClick={() => openInfoModal('help')}
              >
                <span>Need help?</span>
                <ArrowRight size={14} />
              </button>
            </div>
          </div>

          <div style={{ marginBottom: '12px' }}>
            <span className="form-private-tag">PRIVATE WORKSPACE</span>
          </div>
        </div>

        <div className="auth-desktop-form-center">
          {renderAuthStepContent(false)}
        </div>

        <div className="form-footer-section">
          <div className="form-footer-row-1">
            <span>Secure access. Shared vision.</span>
            <button
              type="button"
              className="form-text-link is-active"
              onClick={() => openInfoModal('privacy')}
            >
              Privacy policy →
            </button>
          </div>
          <div className="form-footer-row-2">
            <span>Having trouble with your invitation or account? </span>
            <button
              type="button"
              className="form-text-link is-active"
              onClick={() => openInfoModal('team')}
            >
              Contact your project team →
            </button>
          </div>
        </div>
      </div>
      {renderInfoModal()}
    </div>
  );
};
