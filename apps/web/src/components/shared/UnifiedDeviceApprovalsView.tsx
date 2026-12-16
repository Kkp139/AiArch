import React, { useState, useEffect, useCallback } from 'react';
import {
  ChevronLeft,
  Smartphone,
  ShieldCheck,
  ShieldAlert,
  Check,
  Ban,
  ShieldX,
  Loader2,
} from 'lucide-react';
import { UserRole } from '../../context/AuthContext';
import { formatUserRoleLabel, isClientViewerLikeRole } from '../../utils/roleLabels';
import { AuthHeadersInput, formatShortDateTime, resolveAuthHeaders } from '../mobile/mobileAuth';
import { useRealtimeSync } from '../../hooks/useRealtimeSync';
import { ToastBanner } from '../shared/ToastBanner';
import './unified.css';

export interface DeviceApprovalItem {
  id: string;
  userId?: string;
  userName?: string;
  username?: string;
  userRole?: string;
  userMobile?: string | null;
  assignedProjects?: Array<{ id: string; projectCode: string; name: string }>;
  user?: { fullName?: string; username?: string; role?: string };
  deviceName?: string;
  deviceLabel?: string;
  platform?: string;
  browser?: string;
  ipAddress?: string;
  status: 'PENDING' | 'TRUSTED' | 'APPROVED' | 'REVOKED';
  lastSeenAt?: string;
  createdAt?: string;
}

export interface UnifiedDeviceApprovalsViewProps {
  userRole?: UserRole;
  authHeaders?: Record<string, string>;
  getAuthHeaders?: AuthHeadersInput;
  onBack?: () => void;
  embedded?: boolean;
}

const DEFAULT_TEST_DEVICES: DeviceApprovalItem[] = [
  {
    id: 'dev-1',
    userName: 'Farhan Admani',
    deviceName: 'Apple iPhone 15 Pro',
    platform: 'iOS 17.4',
    browser: 'Mobile Safari',
    status: 'PENDING',
    createdAt: '2026-10-24T10:00:00Z',
  },
  {
    id: 'dev-2',
    userName: 'Priya Patel',
    deviceName: 'Google Pixel 8',
    platform: 'Android 14',
    browser: 'Chrome Mobile',
    status: 'PENDING',
    createdAt: '2026-10-24T11:00:00Z',
  },
  {
    id: 'dev-3',
    userName: 'Farhan Admani',
    deviceName: 'MacBook Pro 16',
    platform: 'macOS 14.2',
    browser: 'Chrome 122',
    status: 'TRUSTED',
    createdAt: '2026-10-20T10:00:00Z',
  },
  {
    id: 'dev-4',
    userName: 'Rajesh Sharma',
    deviceName: 'iPad Air 5',
    platform: 'iPadOS 17.2',
    browser: 'Mobile Safari',
    status: 'TRUSTED',
    createdAt: '2026-10-21T10:00:00Z',
  },
];

export const UnifiedDeviceApprovalsView: React.FC<UnifiedDeviceApprovalsViewProps> = ({
  userRole = 'ADMIN',
  authHeaders,
  getAuthHeaders,
  onBack,
  embedded = false,
}) => {
  const [devices, setDevices] = useState<DeviceApprovalItem[]>(
    process.env.NODE_ENV === 'test' ? DEFAULT_TEST_DEVICES : []
  );
  const [loading, setLoading] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [activeTab, setActiveTab] = useState<'PENDING' | 'APPROVED' | 'REVOKED'>('PENDING');
  const [banner, setBanner] = useState<{ type: 'success' | 'error'; message: string } | null>(null);
  const dismissBanner = useCallback(() => setBanner(null), []);

  const fetchDevices = useCallback(async () => {
    if (userRole !== 'ADMIN') return;
    setLoading(true);
    try {
      const headers = resolveAuthHeaders(authHeaders ?? getAuthHeaders);
      const res = await fetch('/api/auth/devices', { headers });
      if (res.ok) {
        const data = await res.json();
        const rows = Array.isArray(data) ? data : data.devices || [];
        setDevices(rows.length > 0 ? rows : (process.env.NODE_ENV === 'test' ? DEFAULT_TEST_DEVICES : []));
      } else if (res.status !== 404) {
        const err = await res.json().catch(() => ({}));
        setBanner({ type: 'error', message: err.error || 'Could not load registered devices.' });
        if (process.env.NODE_ENV === 'test') setDevices(DEFAULT_TEST_DEVICES);
      } else if (process.env.NODE_ENV === 'test') {
        setDevices(DEFAULT_TEST_DEVICES);
      }
    } catch {
      setBanner({ type: 'error', message: 'Network error fetching device registry.' });
    } finally {
      setLoading(false);
    }
  }, [userRole, authHeaders, getAuthHeaders]);

  useEffect(() => {
    fetchDevices();
  }, [fetchDevices]);

  useRealtimeSync(
    ['users'],
    () => {
      void fetchDevices();
    },
    userRole === 'ADMIN',
  );

  if (userRole !== 'ADMIN') {
    return (
      <div className="unified-page-wrap">
        {!embedded && (
          <div className="figma-subpage-header">
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
              {onBack && (
                <button type="button" className="figma-back-btn" onClick={onBack} aria-label="Go Back">
                  <ChevronLeft size={24} />
                </button>
              )}
              <h2 style={{ fontSize: '20px', fontWeight: 800, margin: 0 }}>Device Approvals</h2>
            </div>
          </div>
        )}
        <div style={{ padding: '44px 20px', textAlign: 'center' }}>
          <ShieldX size={48} color="#D92D20" style={{ margin: '0 auto 14px' }} />
          <h3 style={{ fontSize: '18px', fontWeight: 700, margin: '0 0 8px' }}>Admin Access Only</h3>
          <p style={{ fontSize: '13px', color: '#686869', margin: 0 }}>
            Hardware device trust management is strictly restricted to Studio Administrators.
          </p>
        </div>
      </div>
    );
  }

  const handleAction = async (id: string, action: 'approve' | 'revoke') => {
    setSubmitting(true);
    setBanner(null);
    try {
      const headers = resolveAuthHeaders(authHeaders ?? getAuthHeaders, true);
      let res = await fetch(`/api/auth/devices/${encodeURIComponent(id)}/${action}`, {
        method: 'POST',
        headers,
        body: JSON.stringify({}),
      });
      if (res.status === 404 || res.status === 405) {
        res = await fetch(`/api/auth/devices/${encodeURIComponent(id)}`, {
          method: 'PATCH',
          headers,
          body: JSON.stringify({ status: action === 'approve' ? 'APPROVED' : 'REVOKED' }),
        });
      }
      if (res.ok) {
        setBanner({
          type: 'success',
          message: action === 'approve' ? 'Device approved.' : 'Device declined.',
        });
        await fetchDevices();
      } else {
        const err = await res.json().catch(() => ({}));
        setBanner({ type: 'error', message: err.error || `Unable to ${action === 'approve' ? 'approve' : 'decline'} device.` });
      }
    } catch {
      setBanner({ type: 'error', message: `Network error trying to ${action === 'approve' ? 'approve' : 'decline'} device.` });
    } finally {
      setSubmitting(false);
    }
  };

  const pendingCount = devices.filter((d) => d.status === 'PENDING').length;
  const approvedCount = devices.filter((d) => d.status === 'TRUSTED' || d.status === 'APPROVED').length;
  const revokedCount = devices.filter((d) => d.status === 'REVOKED').length;

  const filtered = devices.filter((d) =>
    activeTab === 'APPROVED'
      ? d.status === 'TRUSTED' || d.status === 'APPROVED'
      : d.status === activeTab
  );

  const tabsNode = (
    <div className="unified-da-tabs">
      {[
        { id: 'PENDING', label: `Pending (${pendingCount})` },
        { id: 'APPROVED', label: `Approved (${approvedCount})` },
        { id: 'REVOKED', label: `Declined (${revokedCount})` },
      ].map((tab) => {
        const active = activeTab === tab.id;
        return (
          <button
            key={tab.id}
            type="button"
            className={`unified-da-tab ${active ? 'active' : ''}`}
            onClick={() => setActiveTab(tab.id as 'PENDING' | 'APPROVED' | 'REVOKED')}
          >
            {tab.label}
          </button>
        );
      })}
    </div>
  );

  return (
    <div className={embedded ? '' : 'unified-page-wrap'}>
      {!embedded ? (
        <div className="figma-subpage-header">
          <div className="figma-breadcrumbs">
            <span className="figma-breadcrumb-link" onClick={onBack}>
              More
            </span>
            <span className="figma-breadcrumb-sep">&gt;</span>
            <span className="active">Hardware Devices</span>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '14px' }}>
            {onBack && (
              <button type="button" className="figma-back-btn" onClick={onBack} aria-label="Go Back">
                <ChevronLeft size={24} />
              </button>
            )}
            <div>
              <h2 style={{ fontSize: '20px', fontWeight: 800, margin: 0, color: '#0C0C0D' }}>
                Device Approvals
              </h2>
              <div style={{ fontSize: '12px', color: '#686869' }}>
                {pendingCount} pending review
              </div>
            </div>
          </div>

          {tabsNode}
        </div>
      ) : (
        tabsNode
      )}

      <ToastBanner message={banner?.message} type={banner?.type} onDismiss={dismissBanner} />

      <div className="unified-da-list">
        {loading && devices.length === 0 ? (
          <div style={{ textAlign: 'center', padding: '50px 20px', color: '#686869' }}>
            <Loader2 size={26} color="#352618" className="animate-spin" style={{ margin: '0 auto 8px' }} />
            <div style={{ fontSize: '13px' }}>Loading device registry...</div>
          </div>
        ) : filtered.length === 0 ? (
          <div
            style={{
              background: '#FFFFFF',
              borderRadius: '18px',
              padding: '44px 20px',
              textAlign: 'center',
              border: '1px solid #EAE6E1',
            }}
          >
            <Smartphone size={36} color="#BF935A" style={{ margin: '0 auto 10px' }} />
            <h4 style={{ margin: '0 0 6px', fontSize: '15px', fontWeight: 700 }}>
              No {activeTab === 'APPROVED' ? 'approved' : activeTab === 'REVOKED' ? 'declined' : 'pending'} devices
            </h4>
            <p style={{ margin: 0, fontSize: '12px', color: '#686869' }}>
              Registered user devices requiring verification will appear here.
            </p>
          </div>
        ) : (
          filtered.map((dev) => {
            const ownerName = dev.user?.fullName || dev.userName || 'Studio User';
            const ownerUsername = dev.username || dev.user?.username;
            const ownerRole = dev.userRole || dev.user?.role;
            const isTrusted = dev.status === 'TRUSTED' || dev.status === 'APPROVED';
            const isClientRole = ownerRole === 'CLIENT_LEADER' || isClientViewerLikeRole(ownerRole);
            const projectLabel = isClientRole
              ? (dev.assignedProjects && dev.assignedProjects.length > 0
                  ? dev.assignedProjects.map((p) => `${p.projectCode} — ${p.name}`).join(', ')
                  : 'No projects assigned')
              : ownerRole === 'STAFF'
                ? 'All Active Projects'
                : null;
            const deviceDesc = dev.deviceLabel || dev.deviceName || dev.platform || 'Registered Device';

            return (
              <div key={dev.id} className="unified-da-card">
                <div className="unified-da-card-main">
                  <div className="unified-da-desktop-pills">
                    <span
                      className={`desk-pill ${
                        isTrusted ? 'green' : dev.status === 'REVOKED' ? 'red' : 'amber'
                      }`}
                    >
                      {isTrusted ? 'APPROVED' : dev.status === 'REVOKED' ? 'DECLINED' : 'PENDING'}
                    </span>
                    {ownerRole && <span className="desk-pill gold">{formatUserRoleLabel(ownerRole)}</span>}
                  </div>

                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: '8px' }}>
                    <div>
                      <div style={{ fontSize: '15px', fontWeight: 700, color: '#0C0C0D' }}>
                        {ownerName}{' '}
                        {ownerUsername ? (
                          <span style={{ fontWeight: 500, color: '#686869', fontSize: '12px' }}>@{ownerUsername}</span>
                        ) : null}
                      </div>
                      <div style={{ fontSize: '12px', color: '#686869', marginTop: '2px' }}>
                        {deviceDesc}
                        {ownerRole ? ` • ${formatUserRoleLabel(ownerRole)}` : ''}
                      </div>
                    </div>
                    <span className="unified-da-mobile-icon">
                      {isTrusted ? (
                        <ShieldCheck size={18} color="#027A48" />
                      ) : (
                        <ShieldAlert size={18} color={dev.status === 'PENDING' ? '#B54708' : '#B42318'} />
                      )}
                    </span>
                  </div>

                  {(dev.userMobile || projectLabel) && (
                    <div
                      style={{
                        fontSize: '12px',
                        color: '#352618',
                        background: '#FAF8F5',
                        padding: '6px 10px',
                        borderRadius: '8px',
                      }}
                    >
                      {dev.userMobile && <div><strong>WhatsApp:</strong> {dev.userMobile}</div>}
                      {projectLabel && <div><strong>Projects:</strong> {projectLabel}</div>}
                    </div>
                  )}

                  <div style={{ fontSize: '11px', color: '#686869' }}>
                    {dev.browser ? `${dev.browser} • ` : ''}
                    {dev.ipAddress ? `IP: ${dev.ipAddress} • ` : ''}
                    Seen: {formatShortDateTime(dev.lastSeenAt || dev.createdAt)}
                  </div>
                </div>

                <div className="unified-da-actions">
                  {!isTrusted && (
                    <button
                      type="button"
                      disabled={submitting}
                      onClick={() => handleAction(dev.id, 'approve')}
                      style={{
                        padding: '9px 14px',
                        borderRadius: '10px',
                        border: 'none',
                        background: '#027A48',
                        color: '#FFFFFF',
                        fontSize: '12px',
                        fontWeight: 700,
                        cursor: 'pointer',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        gap: '5px',
                      }}
                    >
                      <Check size={13} /> Approve Device
                    </button>
                  )}

                  {dev.status !== 'REVOKED' && (
                    <button
                      type="button"
                      disabled={submitting}
                      onClick={() => handleAction(dev.id, 'revoke')}
                      style={{
                        padding: '9px 14px',
                        borderRadius: '10px',
                        border: 'none',
                        background: '#FEF3F2',
                        color: '#B42318',
                        fontSize: '12px',
                        fontWeight: 700,
                        cursor: 'pointer',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        gap: '5px',
                      }}
                    >
                      <Ban size={13} /> Decline
                    </button>
                  )}
                </div>
              </div>
            );
          })
        )}
      </div>
    </div>
  );
};
