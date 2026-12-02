import React, { useState, useEffect } from 'react';
import { Download, Share2, PlusSquare, X, AppWindow, MonitorSmartphone } from 'lucide-react';
import { usePwaInstall } from '../../pwa/usePwaInstall';

export const PwaInstallPrompt: React.FC = () => {
  const {
    platform,
    showGuideModal,
    canShowBanner,
    triggerInstall,
    dismissBanner,
    closeGuideModal,
  } = usePwaInstall();

  const [isDesktop, setIsDesktop] = useState(() =>
    typeof window !== 'undefined' ? window.innerWidth >= 768 : true
  );

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const handleResize = () => setIsDesktop(window.innerWidth >= 768);
    window.addEventListener('resize', handleResize);
    return () => window.removeEventListener('resize', handleResize);
  }, []);

  if (!canShowBanner && !showGuideModal) {
    return null;
  }

  return (
    <>
      {/* Floating Light Luxury Studio Install Card — bottom-right on Desktop, bottom-center on Mobile */}
      {canShowBanner && (
        <div
          className="pwa-install-banner"
          role="region"
          aria-label="Install A&F Design Portal App"
          style={
            isDesktop
              ? {
                  position: 'fixed',
                  bottom: '24px',
                  right: '24px',
                  width: 'auto',
                  minWidth: '390px',
                  maxWidth: '460px',
                  backgroundColor: '#FFFFFF',
                  border: '1px solid rgba(17, 24, 39, 0.08)',
                  borderRadius: '18px',
                  padding: '12px 16px',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: '14px',
                  boxShadow: '0 14px 40px rgba(15, 23, 42, 0.14)',
                  zIndex: 9990,
                }
              : {
                  position: 'fixed',
                  bottom: 'max(16px, calc(var(--sab, 0px) + 16px))',
                  left: '16px',
                  right: '16px',
                  backgroundColor: '#FFFFFF',
                  border: '1px solid rgba(17, 24, 39, 0.08)',
                  borderRadius: '18px',
                  padding: '12px 14px',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: '10px',
                  boxShadow: '0 14px 40px rgba(15, 23, 42, 0.16)',
                  zIndex: 9990,
                }
          }
        >
          {/* Left: Mini Phone Preview + Title/Subtitle */}
          <div style={{ display: 'flex', alignItems: 'center', gap: '12px', minWidth: 0, flex: 1 }}>
            {/* Mini Phone Mockup Badge */}
            <div
              aria-hidden="true"
              style={{
                width: '38px',
                height: '50px',
                borderRadius: '9px',
                backgroundColor: '#FBF8F3',
                border: '2px solid #1F2937',
                boxShadow: '0 4px 10px rgba(0,0,0,0.12)',
                display: 'flex',
                flexDirection: 'column',
                alignItems: 'center',
                justifyContent: 'center',
                position: 'relative',
                flexShrink: 0,
                transform: 'rotate(-6deg)',
                overflow: 'hidden',
              }}
            >
              <div
                style={{
                  width: '12px',
                  height: '2.5px',
                  borderRadius: '999px',
                  backgroundColor: '#1F2937',
                  position: 'absolute',
                  top: '3px',
                }}
              />
              <img
                src="/favicon.svg"
                alt=""
                style={{
                  width: '24px',
                  height: '21px',
                  borderRadius: '5px',
                  marginTop: '4px',
                  objectFit: 'contain',
                }}
              />
            </div>

            <div style={{ minWidth: 0 }}>
              <div
                style={{
                  fontSize: '14px',
                  fontWeight: 700,
                  color: '#111827',
                  letterSpacing: '-0.2px',
                  lineHeight: 1.25,
                  whiteSpace: 'nowrap',
                  overflow: 'hidden',
                  textOverflow: 'ellipsis',
                }}
              >
                Install a&amp;f design Portal
              </div>
              <div
                style={{
                  fontSize: '12px',
                  color: '#6B7280',
                  lineHeight: 1.3,
                  marginTop: '2px',
                  whiteSpace: 'nowrap',
                  overflow: 'hidden',
                  textOverflow: 'ellipsis',
                }}
              >
                Quick access to your projects, anywhere.
              </div>
            </div>
          </div>

          {/* Right: Install App CTA + Close X */}
          <div style={{ display: 'flex', alignItems: 'center', gap: '6px', flexShrink: 0 }}>
            <button
              type="button"
              onClick={triggerInstall}
              aria-label="Install App"
              style={{
                backgroundColor: '#BF935A',
                color: '#FFFFFF',
                border: 'none',
                borderRadius: '10px',
                padding: isDesktop ? '9px 16px' : '8px 12px',
                fontSize: '12px',
                fontWeight: 600,
                cursor: 'pointer',
                display: 'flex',
                alignItems: 'center',
                gap: '6px',
                whiteSpace: 'nowrap',
                boxShadow: '0 2px 8px rgba(191, 147, 90, 0.3)',
              }}
            >
              <Download size={14} />
              <span>Install App</span>
            </button>

            <button
              type="button"
              onClick={() => dismissBanner(7)}
              aria-label="Dismiss installation banner"
              style={{
                backgroundColor: 'transparent',
                border: 'none',
                color: '#6B7280',
                padding: '6px',
                borderRadius: '8px',
                cursor: 'pointer',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
              }}
            >
              <X size={16} />
            </button>
          </div>
        </div>
      )}

      {/* Step-by-Step Installation Modal for Safari (iOS & MacBook) / Manual Browsers */}
      {showGuideModal && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="pwa-install-guide-title"
          style={{
            position: 'fixed',
            inset: 0,
            backgroundColor: 'rgba(15, 23, 42, 0.55)',
            backdropFilter: 'blur(6px)',
            WebkitBackdropFilter: 'blur(6px)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            padding: '20px',
            zIndex: 10000,
          }}
          onClick={closeGuideModal}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            style={{
              backgroundColor: '#FFFFFF',
              border: '1px solid rgba(17, 24, 39, 0.1)',
              borderRadius: '22px',
              padding: '26px 24px',
              maxWidth: '420px',
              width: '100%',
              boxShadow: '0 24px 60px rgba(15, 23, 42, 0.22)',
              color: '#111827',
            }}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '14px' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                <img
                  src="/favicon.svg"
                  alt="A&F Design"
                  style={{ width: '34px', height: '30px', borderRadius: '7px' }}
                />
                <h3
                  id="pwa-install-guide-title"
                  style={{ fontSize: '16px', fontWeight: 700, color: '#111827', margin: 0 }}
                >
                  {platform === 'mac-safari'
                    ? 'Install on MacBook (Safari)'
                    : platform === 'ios'
                    ? 'Install on iPhone / iPad'
                    : 'Install a&f design Portal'}
                </h3>
              </div>
              <button
                type="button"
                onClick={closeGuideModal}
                aria-label="Close dialog"
                style={{
                  backgroundColor: 'transparent',
                  border: 'none',
                  color: '#6B7280',
                  padding: '4px',
                  cursor: 'pointer',
                }}
              >
                <X size={18} />
              </button>
            </div>

            <p style={{ fontSize: '13px', color: '#4B5563', lineHeight: 1.5, marginBottom: '18px' }}>
              {platform === 'mac-safari'
                ? 'Add a&f design Portal to your Mac Dock so it opens directly as a dedicated app:'
                : platform === 'ios'
                ? 'Add a&f design Portal to your Home Screen in Safari for a full-screen native app experience:'
                : 'Install a&f design Portal on your device for instant app access:'}
            </p>

            {platform === 'mac-safari' ? (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '14px', marginBottom: '22px' }}>
                <StepRow
                  step={1}
                  title="Open the File or Share menu"
                  desc={
                    <>
                      Click <strong>File</strong> in the top Mac menu bar or the <Share2 size={13} style={{ color: '#BF935A', display: 'inline' }} /> <strong>Share</strong> icon in Safari.
                    </>
                  }
                />
                <StepRow
                  step={2}
                  title='Choose "Add to Dock..."'
                  desc={
                    <>
                      Select <AppWindow size={13} style={{ color: '#BF935A', display: 'inline' }} /> <strong>Add to Dock</strong> from the menu.
                    </>
                  }
                />
                <StepRow
                  step={3}
                  title='Click "Add"'
                  desc="The A&F Design app icon will appear in your Dock and Launchpad."
                />
              </div>
            ) : platform === 'ios' ? (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '14px', marginBottom: '22px' }}>
                <StepRow
                  step={1}
                  title="Tap the Share Button"
                  desc={
                    <>
                      Tap <Share2 size={13} style={{ color: '#3B82F6', display: 'inline' }} /> at the bottom or top bar of Safari.
                    </>
                  }
                />
                <StepRow
                  step={2}
                  title='Select "Add to Home Screen"'
                  desc={
                    <>
                      Scroll down and tap <PlusSquare size={13} style={{ color: '#BF935A', display: 'inline' }} /> <strong>Add to Home Screen</strong>.
                    </>
                  }
                />
                <StepRow
                  step={3}
                  title='Tap "Add" in Top Right'
                  desc="The A&F Design app will be placed directly on your Home Screen."
                />
              </div>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '14px', marginBottom: '22px' }}>
                <StepRow
                  step={1}
                  title="Open Browser Install Option"
                  desc={
                    <>
                      Click the <MonitorSmartphone size={13} style={{ color: '#BF935A', display: 'inline' }} /> <strong>Install</strong> icon in your browser address bar, or open the browser menu (⋮).
                    </>
                  }
                />
                <StepRow
                  step={2}
                  title='Confirm "Install App"'
                  desc="Links to the portal will open directly in the installed app window."
                />
              </div>
            )}

            <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
              <button
                type="button"
                onClick={closeGuideModal}
                style={{
                  width: '100%',
                  backgroundColor: '#BF935A',
                  color: '#FFFFFF',
                  border: 'none',
                  padding: '11px',
                  borderRadius: '10px',
                  fontSize: '14px',
                  fontWeight: 600,
                  cursor: 'pointer',
                }}
              >
                Got it
              </button>
              <button
                type="button"
                onClick={() => dismissBanner(30)}
                style={{
                  width: '100%',
                  backgroundColor: 'transparent',
                  color: '#6B7280',
                  border: 'none',
                  padding: '8px',
                  borderRadius: '8px',
                  fontSize: '12px',
                  fontWeight: 500,
                  cursor: 'pointer',
                }}
              >
                I already installed it
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
};

const StepRow: React.FC<{ step: number; title: string; desc: React.ReactNode }> = ({ step, title, desc }) => (
  <div style={{ display: 'flex', gap: '12px', alignItems: 'flex-start' }}>
    <div
      style={{
        width: '28px',
        height: '28px',
        borderRadius: '8px',
        backgroundColor: '#FBF6EE',
        border: '1px solid rgba(191, 147, 90, 0.35)',
        color: '#9A6F38',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        fontWeight: 700,
        fontSize: '12px',
        flexShrink: 0,
      }}
    >
      {step}
    </div>
    <div>
      <div style={{ fontSize: '13px', fontWeight: 600, color: '#111827' }}>{title}</div>
      <div style={{ fontSize: '12px', color: '#6B7280', marginTop: '2px', lineHeight: 1.4 }}>{desc}</div>
    </div>
  </div>
);
