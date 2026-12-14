import React, { useState, useEffect, useCallback } from 'react';
import './auth.css';
import { EditorialPanel } from './EditorialPanel';
import { SignInForm } from './SignInForm';
import { useAuth } from '../../context/AuthContext';
import { formatUserRoleLabel, isClientViewerLikeRole } from '../../utils/roleLabels';
import { useResponsive } from '../../hooks/useResponsive';
import { usePwaInstall } from '../../pwa/usePwaInstall';
import { ArrowRight, X, ShieldCheck, Headphones, Users, Download, Smartphone, Loader2, CheckCircle2, RefreshCw } from 'lucide-react';

type AuthStep = 'SIGN_IN' | 'DEVICE_CONFIRM' | 'DEVICE_WAITING';
type InfoModalTopic = 'help' | 'privacy' | 'team' | null;

interface DeviceApprovalPreview {
  id: string;
  username: string;
  fullName: string;
  mobile?: string | null;
  role: string;
  projects?: Array<{ id: string; projectCode: string; name: string }>;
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
    body: 'Need assistance accessing your studio account or invitation? Reach A&F Design support at support@afdesign.studio or contact your project coordinator.',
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
  const [approvalChallengeToken, setApprovalChallengeToken] = useState('');
  const [userPreview, setUserPreview] = useState<DeviceApprovalPreview | null>(null);
  const [deviceBusy, setDeviceBusy] = useState(false);
  const [deviceError, setDeviceError] = useState<string | null>(null);
  const [deviceApprovedSuccess, setDeviceApprovedSuccess] = useState(false);
  const [infoModal, setInfoModal] = useState<InfoModalTopic>(null);

  useEffect(() => {
    if (typeof window !== 'undefined' && window.location.pathname === '/setup-password') {
      window.history.replaceState({}, '', '/');
    }
  }, []);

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
        setTimeout(() => {
          login(data.user, data.token);
        }, 600);
      }
    } catch {
      // silent retry on transient poll error
    }
  }, [approvalChallengeToken, step, login]);

  useEffect(() => {
    if (step !== 'DEVICE_WAITING' || deviceApprovedSuccess || deviceError) return;
    const timer = window.setInterval(() => {
      void pollApprovalStatus();
    }, 3000);
    return () => window.clearInterval(timer);
  }, [step, deviceApprovedSuccess, deviceError, pollApprovalStatus]);

  const resetToSignIn = () => {
    setStep('SIGN_IN');
    setApprovalChallengeToken('');
    setUserPreview(null);
    setDeviceError(null);
    setDeviceApprovedSuccess(false);
  };

  const renderInfoModal = () => {
    if (!infoModal) return null;
    const content = INFO_MODAL_CONTENT[infoModal];
    return (
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="auth-info-modal-title"
        style={{
          position: 'fixed',
          inset: 0,
          zIndex: 1200,
          backgroundColor: 'rgba(12, 12, 13, 0.55)',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          padding: '20px',
        }}
        onClick={() => setInfoModal(null)}
      >
        <div
          style={{
            width: '100%',
            maxWidth: '420px',
            backgroundColor: '#FFFFFF',
            borderRadius: '16px',
            padding: '24px',
            boxShadow: '0 20px 50px rgba(0, 0, 0, 0.25)',
            border: '1px solid #EAEAED',
          }}
          onClick={(e) => e.stopPropagation()}
        >
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '12px' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px', color: '#BF935A' }}>
              {infoModal === 'privacy' ? <ShieldCheck size={18} /> : infoModal === 'team' ? <Users size={18} /> : <Headphones size={18} />}
              <h3 id="auth-info-modal-title" style={{ margin: 0, fontSize: '16px', fontWeight: 700, color: '#0C0C0D' }}>
                {content.title}
              </h3>
            </div>
            <button
              type="button"
              onClick={() => setInfoModal(null)}
              aria-label="Close dialog"
              style={{
                background: 'none',
                border: 'none',
                cursor: 'pointer',
                color: '#686869',
                padding: '4px',
              }}
            >
              <X size={18} />
            </button>
          </div>
          <p style={{ margin: '0 0 18px 0', fontSize: '13.5px', lineHeight: 1.6, color: '#4A4A4C' }}>
            {content.body}
          </p>
          <button
            type="button"
            onClick={() => setInfoModal(null)}
            style={{
              width: '100%',
              height: '40px',
              backgroundColor: '#BF935A',
              color: '#FFFFFF',
              border: 'none',
              borderRadius: '8px',
              fontSize: '14px',
              fontWeight: 600,
              cursor: 'pointer',
            }}
          >
            Got it
          </button>
        </div>
      </div>
    );
  };

  const renderAuthStepContent = () => (
    <>
      {step === 'SIGN_IN' && <SignInForm onSuccess={handleSignInSuccess} />}

      {step === 'DEVICE_CONFIRM' && userPreview && (
        <div className="form-body-wrapper" data-testid="device-approval-confirm">
          <div style={{ display: 'flex', alignItems: 'center', gap: '10px', marginBottom: '8px' }}>
            <div style={{ width: '36px', height: '36px', borderRadius: '10px', backgroundColor: '#FAF5ED', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
              <Smartphone size={18} color="#BF935A" />
            </div>
            <h2 className="form-heading" style={{ margin: 0 }}>Device Approval Required</h2>
          </div>
          <p className="form-description" style={{ marginBottom: '16px' }}>
            Verify your account details below and send a device approval request to your Studio Administrator.
          </p>

          {deviceError && (
            <div className="form-alert-error" style={{ marginBottom: '14px' }}>
              <span>{deviceError}</span>
            </div>
          )}

          <div className="form-group">
            <label className="form-label">Full Name</label>
            <input
              type="text"
              className="form-input"
              value={userPreview.fullName}
              readOnly
              disabled
              style={{ backgroundColor: '#F5F5F7', color: '#1D1D1F', cursor: 'not-allowed' }}
            />
          </div>

          <div className="form-group">
            <label className="form-label">WhatsApp Number</label>
            <input
              type="text"
              className="form-input"
              value={userPreview.mobile || '—'}
              readOnly
              disabled
              style={{ backgroundColor: '#F5F5F7', color: '#1D1D1F', cursor: 'not-allowed' }}
            />
          </div>

          <div style={{ fontSize: '12px', color: '#686869', marginBottom: '16px', padding: '10px 12px', borderRadius: '10px', backgroundColor: '#FAF8F5', border: '1px solid #EAE4DA' }}>
            <div><strong>Username:</strong> @{userPreview.username} • <strong>Role:</strong> {formatUserRoleLabel(userPreview.role)}</div>
            {(userPreview.role === 'CLIENT_LEADER' || isClientViewerLikeRole(userPreview.role)) && userPreview.projects && userPreview.projects.length > 0 && (
              <div style={{ marginTop: '4px' }}>
                <strong>Projects:</strong> {userPreview.projects.map((p) => `${p.projectCode} — ${p.name}`).join(', ')}
              </div>
            )}
          </div>

          <button
            type="button"
            className="form-primary-btn"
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

          <button
            type="button"
            onClick={resetToSignIn}
            style={{ width: '100%', marginTop: '10px', padding: '10px', border: 'none', background: 'transparent', color: '#686869', fontSize: '13px', fontWeight: 600, cursor: 'pointer' }}
          >
            Back to Sign In
          </button>
        </div>
      )}

      {step === 'DEVICE_WAITING' && userPreview && (
        <div className="form-body-wrapper" data-testid="device-approval-waiting">
          <div style={{ display: 'flex', alignItems: 'center', gap: '10px', marginBottom: '8px' }}>
            <div style={{ width: '36px', height: '36px', borderRadius: '10px', backgroundColor: deviceApprovedSuccess ? '#ECFDF3' : '#FAF5ED', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
              {deviceApprovedSuccess ? <CheckCircle2 size={20} color="#027A48" /> : <Loader2 size={18} color="#BF935A" className="animate-spin" />}
            </div>
            <h2 className="form-heading" style={{ margin: 0 }}>
              {deviceApprovedSuccess ? 'Device Approved!' : 'Waiting for Admin Approval'}
            </h2>
          </div>
          <p className="form-description" style={{ marginBottom: '16px' }}>
            {deviceApprovedSuccess
              ? 'Your device is approved! Signing you in to the studio portal...'
              : `Your request has been sent to the Studio Administrator for ${userPreview.fullName} (@${userPreview.username}). Once approved, you will be logged in automatically.`}
          </p>

          {deviceError && (
            <div className="form-alert-error" style={{ marginBottom: '14px' }}>
              <span>{deviceError}</span>
            </div>
          )}

          {!deviceApprovedSuccess && (
            <button
              type="button"
              className="form-primary-btn"
              onClick={() => void pollApprovalStatus()}
              data-testid="check-approval-status-btn"
            >
              <RefreshCw size={16} />
              <span>Check Approval Status</span>
            </button>
          )}

          <button
            type="button"
            onClick={resetToSignIn}
            style={{ width: '100%', marginTop: '10px', padding: '10px', border: 'none', background: 'transparent', color: '#686869', fontSize: '13px', fontWeight: 600, cursor: 'pointer' }}
          >
            Back to Sign In
          </button>
        </div>
      )}
    </>
  );

  if (isMobile) {
    return (
      <div
        style={{
          backgroundColor: '#0C0C0D',
          width: '100%',
          height: '100dvh',
          minHeight: '100dvh',
          maxHeight: '100dvh',
          overflow: 'hidden',
          display: 'flex',
          flexDirection: 'column',
          margin: 0,
          padding: 0,
        }}
      >
        <div
          className="figma-mobile-viewport"
          style={{
            width: '100%',
            maxWidth: '100%',
            height: '100dvh',
            minHeight: '100dvh',
            maxHeight: '100dvh',
            overflow: 'hidden',
            display: 'flex',
            flexDirection: 'column',
            backgroundColor: '#0C0C0D',
          }}
        >
          {/* Top Architectural Photo Banner with Editorial Text (Figma: 17:102, 21:3621) */}
          <div
            style={{
              flex: '1 1 auto',
              minHeight: '220px',
              position: 'relative',
              backgroundImage: 'url(/assets/auth/editorial_courtyard_clean.png)',
              backgroundSize: 'cover',
              backgroundPosition: 'center',
              display: 'flex',
              flexDirection: 'column',
              justifyContent: 'space-between',
              padding: 'max(16px, env(safe-area-inset-top, 16px)) 20px 42px 20px',
              boxSizing: 'border-box',
            }}
          >
            <div
              style={{
                position: 'absolute',
                inset: 0,
                background: 'linear-gradient(180deg, rgba(25, 17, 2, 0.44) 0%, rgba(46, 32, 3, 0.05) 42%, #191102 100%)',
              }}
            />

            <div style={{ position: 'relative', zIndex: 2, display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: '12px' }}>
              <div>
                <img src="/assets/auth/asf_logo.svg" alt="asf design" style={{ height: '38px', width: 'auto' }} />
                <div style={{ fontSize: '12px', fontWeight: 500, letterSpacing: '0.08em', color: '#B9B9BA', marginTop: '6px' }}>
                  ARCHITECTURE &amp; INTERIORS
                </div>
              </div>
              {canShowInstallButton && (
                <button
                  type="button"
                  onClick={triggerInstall}
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '6px',
                    padding: '7px 12px',
                    borderRadius: '999px',
                    border: '1px solid rgba(191, 147, 90, 0.55)',
                    backgroundColor: 'rgba(12, 12, 13, 0.72)',
                    backdropFilter: 'blur(8px)',
                    color: '#FFFFFF',
                    fontSize: '12px',
                    fontWeight: 600,
                    cursor: 'pointer',
                    whiteSpace: 'nowrap',
                  }}
                >
                  <Download size={13} color="#BF935A" />
                  <span>Install App</span>
                </button>
              )}
            </div>

            <div style={{ position: 'relative', zIndex: 2 }}>
              <h2 style={{ fontSize: '24px', fontWeight: 800, color: '#E8E8E9', lineHeight: '36px', margin: '0 0 4px 0' }}>
                Great spaces.<br />Built together.
              </h2>
              <p style={{ fontSize: '12px', color: '#F4F4F4', margin: 0, lineHeight: '18px' }}>
                A considered place for every drawing, decision and conversation.
              </p>
            </div>
          </div>

          {/* Curved Bottom Sheet (Figma: 21:3645, 17:123) */}
          <div
            className="mobile-auth-sheet"
            style={{
              backgroundColor: '#E8E8E8',
              borderTop: '2px solid #FFFFFF',
              marginTop: '-28px',
              position: 'relative',
              zIndex: 10,
              flex: '0 0 auto',
              display: 'flex',
              flexDirection: 'column',
              maxHeight: '80dvh',
              overflowY: 'auto',
              WebkitOverflowScrolling: 'touch',
              boxSizing: 'border-box',
              boxShadow: '0 -8px 32px rgba(0, 0, 0, 0.25)',
            }}
          >
            {renderAuthStepContent()}
          </div>
        </div>
        {renderInfoModal()}
      </div>
    );
  }

  return (
    <div className="auth-viewport">
      <EditorialPanel />

      <div className="auth-form-col">
        <div>
          <div className="form-header-row">
            <div className="form-logo-badge">
              <img
                src="/assets/auth/asf_logo.svg"
                alt="asf design"
                className="form-logo-img"
              />
            </div>
            <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
              {canShowInstallButton && (
                <button
                  type="button"
                  onClick={triggerInstall}
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '6px',
                    padding: '6px 12px',
                    borderRadius: '999px',
                    border: '1px solid #E5DFD5',
                    backgroundColor: '#FAF8F5',
                    color: '#352618',
                    fontSize: '12px',
                    fontWeight: 600,
                    cursor: 'pointer',
                    whiteSpace: 'nowrap',
                  }}
                >
                  <Download size={13} color="#BF935A" />
                  <span>Install App</span>
                </button>
              )}
              <button
                type="button"
                className="form-help-link"
                style={{ background: 'none', border: 'none', cursor: 'pointer', padding: 0 }}
                onClick={() => setInfoModal('help')}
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

        <div style={{ flex: 1, display: 'flex', flexDirection: 'column', justifyContent: 'center' }}>
          {renderAuthStepContent()}
        </div>

        <div className="form-footer-section">
          <div className="form-footer-row-1">
            <span>Secure access. Shared vision.</span>
            <button
              type="button"
              className="form-text-link"
              style={{ background: 'none', border: 'none', cursor: 'pointer', padding: 0 }}
              onClick={() => setInfoModal('privacy')}
            >
              Privacy policy →
            </button>
          </div>
          <div className="form-footer-row-2">
            <span>Having trouble with your invitation or account? </span>
            <button
              type="button"
              className="form-text-link"
              style={{ background: 'none', border: 'none', cursor: 'pointer', padding: 0 }}
              onClick={() => setInfoModal('team')}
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
