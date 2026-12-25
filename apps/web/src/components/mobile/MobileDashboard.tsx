import React from 'react';
import {
  FolderKanban,
  CalendarDays,
  CreditCard,
  Megaphone,
  TrendingUp,
  CheckSquare,
  Clock,
  CalendarCheck,
  Target,
  MessageSquare,
  BellRing,
  ShieldCheck,
  Smartphone,
  Briefcase,
  FileText,
  ArrowUpRight,
  LucideIcon,
} from 'lucide-react';
import { UserRole } from '../../context/AuthContext';
import { isClientViewerLikeRole } from '../../utils/roleLabels';

export interface MobileDashboardMetrics {
  projectsCount?: number;
  meetingsCount?: number;
  paymentsCount?: number;
  announcementsCount?: number;
  verificationsCount?: number;
  targetsCount?: number;
  remindersCount?: number;
  unreadChatCount?: number;
}

export interface MobileDashboardProps {
  user: {
    fullName: string;
    role: UserRole;
    showPricing?: boolean;
    allowMeetings?: boolean;
  };
  metrics?: MobileDashboardMetrics;
  attendanceStatus?: {
    isClockedIn: boolean;
    pendingUpdates: string[];
  } | null;
  unreadByModule?: Record<string, number>;
  onNavigate: (tab: string) => void;
  onOpenProfileSlidebar?: () => void;
}

interface ActionCardDef {
  id: string;
  label: string;
  fullLabel: string;
  icon: LucideIcon;
  count?: number;
}

export const MobileDashboard: React.FC<MobileDashboardProps> = ({ user, metrics, attendanceStatus, unreadByModule = {}, onNavigate }) => {
  const getMetricCount = (value?: number): number | undefined => {
    if (!metrics) return undefined;
    return typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : 0;
  };

  const getActionCards = (): ActionCardDef[] => {
    if (user.role === 'ADMIN') {
      return [
        { id: 'projects', label: 'Projects', fullLabel: 'Projects', icon: FolderKanban, count: getMetricCount(metrics?.projectsCount) },
        { id: 'meetings', label: 'Meetings', fullLabel: 'Meetings', icon: CalendarDays, count: getMetricCount(metrics?.meetingsCount) },
        { id: 'payments', label: 'Payments', fullLabel: 'Payments', icon: CreditCard, count: getMetricCount(metrics?.paymentsCount) },
        { id: 'announcements', label: 'Announce', fullLabel: 'Announcements', icon: Megaphone, count: getMetricCount(metrics?.announcementsCount) },
        { id: 'progress', label: 'Report', fullLabel: 'Progress Report', icon: TrendingUp },
        { id: 'verification', label: 'Verification', fullLabel: 'Design Verification', icon: CheckSquare, count: getMetricCount(metrics?.verificationsCount) },
        { id: 'attendance', label: 'Attendance', fullLabel: 'Attendance', icon: Clock },
        { id: 'updates', label: 'Updates', fullLabel: 'Updates', icon: CalendarCheck },
        { id: 'targets', label: 'Targets', fullLabel: 'Targets', icon: Target, count: getMetricCount(metrics?.targetsCount) },
        { id: 'chat', label: 'Chats', fullLabel: 'Chats', icon: MessageSquare, count: getMetricCount(metrics?.unreadChatCount) },
        { id: 'reminders', label: 'Reminders', fullLabel: 'Reminders', icon: BellRing, count: getMetricCount(metrics?.remindersCount) },
        { id: 'policies', label: 'Policies', fullLabel: 'Policies', icon: ShieldCheck },
        { id: 'devices', label: 'Approvals', fullLabel: 'Device Approvals', icon: Smartphone },
        { id: 'portfolio', label: 'Portfolio', fullLabel: 'Portfolio', icon: Briefcase },
      ];
    }

    if (user.role === 'CLIENT_LEADER' || isClientViewerLikeRole(user.role)) {
      const cards: ActionCardDef[] = [
        { id: 'projects', label: 'Projects', fullLabel: 'Projects', icon: FolderKanban, count: getMetricCount(metrics?.projectsCount) },
      ];

      if (user.role === 'CLIENT_LEADER' && user.allowMeetings !== false) {
        cards.push({ id: 'meetings', label: 'Meetings', fullLabel: 'Meetings', icon: CalendarDays, count: getMetricCount(metrics?.meetingsCount) });
      }

      if (user.showPricing) {
        cards.push({ id: 'payments', label: 'Payments', fullLabel: 'Payments', icon: CreditCard, count: getMetricCount(metrics?.paymentsCount) });
      }

      cards.push({ id: 'announcements', label: 'Announce', fullLabel: 'Announcements', icon: Megaphone, count: getMetricCount(metrics?.announcementsCount) });

      if (user.role === 'CLIENT_LEADER') {
        cards.push(
          { id: 'progress', label: 'Report', fullLabel: 'Progress Report', icon: TrendingUp },
          { id: 'chat', label: 'Chats', fullLabel: 'Chats', icon: MessageSquare, count: getMetricCount(metrics?.unreadChatCount) }
        );
      }

      cards.push({ id: 'policies', label: 'Policies', fullLabel: 'Policies', icon: ShieldCheck });
      return cards;
    }

    // STAFF — synced ordering with Desktop
    return [
      { id: 'projects', label: 'Projects', fullLabel: 'Projects', icon: FolderKanban, count: getMetricCount(metrics?.projectsCount) },
      { id: 'announcements', label: 'Announce', fullLabel: 'Announcements', icon: Megaphone, count: getMetricCount(metrics?.announcementsCount) },
      { id: 'verification', label: 'Verification', fullLabel: 'Design Verification', icon: CheckSquare, count: getMetricCount(metrics?.verificationsCount) },
      { id: 'attendance', label: 'Attendance', fullLabel: 'Attendance', icon: Clock },
      { id: 'updates', label: 'Updates', fullLabel: 'Updates', icon: CalendarCheck },
      { id: 'targets', label: 'Targets', fullLabel: 'Targets', icon: Target, count: getMetricCount(metrics?.targetsCount) },
      { id: 'policies', label: 'Policies', fullLabel: 'Policies', icon: ShieldCheck },
    ];
  };

  const actionCards = getActionCards();

  const showPendingBanner =
    user.role === 'STAFF' &&
    Boolean(attendanceStatus?.isClockedIn) &&
    (attendanceStatus?.pendingUpdates?.length ?? 0) > 0;

  const isAdmin = user.role === 'ADMIN';
  const isStaff = user.role === 'STAFF';

  return (
    <div style={{ flex: 1, minWidth: 0, width: '100%', boxSizing: 'border-box', paddingTop: '12px' }}>
      {/* Client Leader Quick Action Header */}
      {user.role === 'CLIENT_LEADER' && (
        <div
          style={{
            display: 'flex',
            justifyContent: 'flex-end',
            padding: '0 20px 12px 20px',
            boxSizing: 'border-box',
          }}
        >
          <button
            type="button"
            data-testid="mobile-request-meeting-btn"
            onClick={() => onNavigate('meetings')}
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: '6px',
              padding: '9px 14px',
              borderRadius: '10px',
              border: 'none',
              background: '#1E1E1F',
              color: '#FFFFFF',
              fontSize: '12.5px',
              fontWeight: 700,
              cursor: 'pointer',
              boxShadow: '0 2px 6px rgba(0, 0, 0, 0.1)',
            }}
          >
            <CalendarDays size={15} />
            <span>Request Meeting</span>
          </button>
        </div>
      )}

      {showPendingBanner && attendanceStatus && (
        <button
          type="button"
          data-testid="mobile-pending-updates-banner"
          onClick={() => onNavigate('updates')}
          style={{
            width: 'calc(100% - 32px)',
            margin: '0 16px 12px 16px',
            padding: '12px 14px',
            borderRadius: '14px',
            border: '1px solid #FDBA74',
            background: '#FFF7ED',
            color: '#7C2D12',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: '10px',
            textAlign: 'left',
            cursor: 'pointer',
            boxSizing: 'border-box',
          }}
        >
          <div style={{ minWidth: 0 }}>
            <div style={{ fontSize: '13px', fontWeight: 800 }}>
              {attendanceStatus.pendingUpdates.length} Work Update{attendanceStatus.pendingUpdates.length > 1 ? 's' : ''} Pending
            </div>
            <div style={{ fontSize: '11px', color: '#9A3412', marginTop: '2px', wordBreak: 'break-word' }}>
              {attendanceStatus.pendingUpdates.join(' • ')}
            </div>
          </div>
          <span
            style={{
              padding: '6px 10px',
              borderRadius: '8px',
              background: '#C2410C',
              color: '#FFFFFF',
              fontSize: '11px',
              fontWeight: 700,
              flexShrink: 0,
            }}
          >
            Update
          </span>
        </button>
      )}
      {/* Role-Aware Action Grid (Figma 01.01 / Home) */}
      <div className="figma-action-grid" style={{ boxSizing: 'border-box' }}>
        {actionCards.map((card) => {
          const IconComponent = card.icon;
          const moduleUnread =
            card.id === 'chat'
              ? unreadByModule.chat ?? unreadByModule.chats ?? 0
              : unreadByModule[card.id] || 0;
          return (
            <button
              key={card.id}
              type="button"
              className="figma-action-card"
              aria-label={card.fullLabel}
              style={{ position: 'relative', boxSizing: 'border-box', minWidth: 0 }}
              onClick={() => onNavigate(card.id)}
            >
              <div className="figma-card-icon-wrap" style={{ position: 'relative' }}>
                <IconComponent size={18} strokeWidth={2} />
                {moduleUnread > 0 && (
                  <span
                    data-testid={`mobile-unread-${card.id}`}
                    style={{
                      position: 'absolute',
                      top: '-7px',
                      right: '-7px',
                      minWidth: '18px',
                      height: '18px',
                      padding: '0 5px',
                      borderRadius: '999px',
                      backgroundColor: '#D70015',
                      color: '#FFFFFF',
                      fontSize: '10px',
                      fontWeight: 700,
                      lineHeight: '18px',
                      display: 'inline-flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      border: '2px solid #FFFFFF',
                      boxShadow: '0 2px 6px rgba(0, 0, 0, 0.2)',
                      boxSizing: 'border-box',
                    }}
                  >
                    {moduleUnread > 99 ? '99+' : moduleUnread}
                  </span>
                )}
              </div>
              <span style={{ wordBreak: 'normal', overflowWrap: 'break-word', maxWidth: '100%' }}>{card.label}</span>
              {typeof card.count === 'number' && card.count > 0 && (
                <span
                  data-testid={`mobile-metric-${card.id}`}
                  style={{
                    position: 'absolute',
                    top: '8px',
                    right: '8px',
                    fontSize: '10px',
                    fontWeight: 700,
                    color: '#886840',
                    backgroundColor: '#F9F4EF',
                    border: '1px solid #EBDECC',
                    borderRadius: '999px',
                    padding: '1px 6px',
                    lineHeight: '14px',
                  }}
                >
                  {card.count > 99 ? '99+' : card.count}
                </span>
              )}
            </button>
          );
        })}
      </div>

      {/* Bottom Action Bar (shown for non-Admin roles; hidden for Admin) */}
      {!isAdmin && (
        <div
          data-testid="mobile-next-move-bar"
          style={{
            margin: '0 20px 24px 20px',
            background: '#FFFFFF',
            border: '1px solid #EAEAEA',
            borderRadius: '14px',
            padding: '14px',
            display: 'flex',
            flexDirection: 'column',
            gap: '12px',
            boxSizing: 'border-box',
          }}
        >
          <div>
            <div style={{ fontSize: '14px', fontWeight: 700, color: '#1E1E1F' }}>
              Make the next move.
            </div>
            <div style={{ fontSize: '12px', color: '#686869', marginTop: '2px' }}>
              Everyday studio tools, one click away.
            </div>
          </div>

          <div
            style={{
              display: 'flex',
              flexDirection: 'column',
              gap: '8px',
            }}
          >
            {isStaff && (
              <button
                type="button"
                onClick={() => onNavigate('projects')}
                data-testid="mobile-quick-action-upload"
                style={{
                  width: '100%',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: '10px',
                  padding: '10px 12px',
                  borderRadius: '10px',
                  border: '1px solid #ECE8E1',
                  background: '#FAF8F5',
                  color: '#1E1E1F',
                  fontSize: '13px',
                  fontWeight: 600,
                  cursor: 'pointer',
                  boxSizing: 'border-box',
                }}
              >
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: '8px' }}>
                  <FileText size={15} color="#686869" />
                  <span>Upload drawing</span>
                </span>
                <ArrowUpRight size={15} color="#686869" />
              </button>
            )}

            {isStaff && (
              <button
                type="button"
                onClick={() => onNavigate('verification')}
                data-testid="mobile-quick-action-approvals"
                style={{
                  width: '100%',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: '10px',
                  padding: '10px 12px',
                  borderRadius: '10px',
                  border: '1px solid #ECE8E1',
                  background: '#FAF8F5',
                  color: '#1E1E1F',
                  fontSize: '13px',
                  fontWeight: 600,
                  cursor: 'pointer',
                  boxSizing: 'border-box',
                }}
              >
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: '8px' }}>
                  <CheckSquare size={15} color="#686869" />
                  <span>Review Approvals</span>
                </span>
                <ArrowUpRight size={15} color="#686869" />
              </button>
            )}

            {user.role === 'CLIENT_LEADER' && (
              <button
                type="button"
                onClick={() => onNavigate('meetings')}
                data-testid="mobile-quick-action-schedule"
                style={{
                  width: '100%',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: '10px',
                  padding: '10px 12px',
                  borderRadius: '10px',
                  border: '1px solid #ECE8E1',
                  background: '#FAF8F5',
                  color: '#1E1E1F',
                  fontSize: '13px',
                  fontWeight: 600,
                  cursor: 'pointer',
                  boxSizing: 'border-box',
                }}
              >
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: '8px' }}>
                  <CalendarDays size={15} color="#686869" />
                  <span>Schedule meeting</span>
                </span>
                <ArrowUpRight size={15} color="#686869" />
              </button>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
