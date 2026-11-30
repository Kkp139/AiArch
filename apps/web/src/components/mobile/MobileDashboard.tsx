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
  LucideIcon,
} from 'lucide-react';
import { UserRole } from '../../context/AuthContext';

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
  onNavigate: (tab: string) => void;
  onOpenProfileSlidebar?: () => void;
}

interface ActionCardDef {
  id: string;
  label: string;
  icon: LucideIcon;
  count?: number;
}

export const MobileDashboard: React.FC<MobileDashboardProps> = ({ user, metrics, onNavigate, onOpenProfileSlidebar }) => {
  const getMetricCount = (value?: number): number | undefined => {
    if (!metrics) return undefined;
    return typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : 0;
  };

  const getActionCards = (): ActionCardDef[] => {
    if (user.role === 'ADMIN') {
      return [
        { id: 'projects', label: 'Projects', icon: FolderKanban, count: getMetricCount(metrics?.projectsCount) },
        { id: 'meetings', label: 'Meetings', icon: CalendarDays, count: getMetricCount(metrics?.meetingsCount) },
        { id: 'payments', label: 'Payments', icon: CreditCard, count: getMetricCount(metrics?.paymentsCount) },
        { id: 'announcements', label: 'Announcements', icon: Megaphone, count: getMetricCount(metrics?.announcementsCount) },
        { id: 'progress', label: 'Progress Report', icon: TrendingUp },
        { id: 'verification', label: 'Verification', icon: CheckSquare, count: getMetricCount(metrics?.verificationsCount) },
        { id: 'attendance', label: 'Attendance', icon: Clock },
        { id: 'updates', label: 'Updates', icon: CalendarCheck },
        { id: 'targets', label: 'Targets', icon: Target, count: getMetricCount(metrics?.targetsCount) },
        { id: 'chat', label: 'Chat', icon: MessageSquare, count: getMetricCount(metrics?.unreadChatCount) },
        { id: 'reminders', label: 'Reminders', icon: BellRing, count: getMetricCount(metrics?.remindersCount) },
        { id: 'policies', label: 'Policies', icon: ShieldCheck },
      ];
    }

    if (user.role === 'CLIENT_LEADER' || user.role === 'CLIENT_VIEWER') {
      const cards: ActionCardDef[] = [
        { id: 'projects', label: 'Projects', icon: FolderKanban, count: getMetricCount(metrics?.projectsCount) },
      ];

      if (user.role === 'CLIENT_LEADER' || user.role === 'CLIENT_VIEWER') {
        cards.push({ id: 'meetings', label: 'Meetings', icon: CalendarDays, count: getMetricCount(metrics?.meetingsCount) });
      }

      if (user.showPricing) {
        cards.push({ id: 'payments', label: 'Payments', icon: CreditCard, count: getMetricCount(metrics?.paymentsCount) });
      }

      cards.push(
        { id: 'announcements', label: 'Announcements', icon: Megaphone, count: getMetricCount(metrics?.announcementsCount) },
        { id: 'progress', label: 'Progress Report', icon: TrendingUp }
      );

      if (user.role === 'CLIENT_LEADER') {
        cards.push({ id: 'chat', label: 'Chat', icon: MessageSquare, count: getMetricCount(metrics?.unreadChatCount) });
      }

      cards.push({ id: 'policies', label: 'Policies', icon: ShieldCheck });
      return cards;
    }

    // STAFF
    return [
      { id: 'projects', label: 'Projects', icon: FolderKanban, count: getMetricCount(metrics?.projectsCount) },
      { id: 'attendance', label: 'Attendance', icon: Clock },
      { id: 'updates', label: 'Updates', icon: CalendarCheck },
      { id: 'targets', label: 'Targets', icon: Target, count: getMetricCount(metrics?.targetsCount) },
      { id: 'announcements', label: 'Announcements', icon: Megaphone, count: getMetricCount(metrics?.announcementsCount) },
      { id: 'verification', label: 'Verification', icon: CheckSquare, count: getMetricCount(metrics?.verificationsCount) },
      { id: 'policies', label: 'Policies', icon: ShieldCheck },
    ];
  };

  const actionCards = getActionCards();

  const hour = new Date().getHours();
  const greeting = hour < 12 ? 'Good Morning' : hour < 17 ? 'Good Afternoon' : 'Good Evening';

  return (
    <div style={{ flex: 1, minWidth: 0, width: '100%', boxSizing: 'border-box' }}>
      {/* Centered Welcome Banner — Clickable Name opens Profile Slidebar */}
      <div
        className="figma-welcome-banner"
        style={{
          boxSizing: 'border-box',
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          textAlign: 'center',
        }}
      >
        <div
          style={{
            fontSize: '12px',
            fontWeight: 600,
            color: '#686869',
            marginBottom: '4px',
            letterSpacing: '0.2px',
          }}
        >
          {greeting}
        </div>
        <button
          type="button"
          onClick={() => onOpenProfileSlidebar?.()}
          data-testid="mobile-dashboard-center-user-btn"
          style={{
            background: 'transparent',
            border: 'none',
            padding: '2px 10px',
            borderRadius: '10px',
            cursor: 'pointer',
          }}
        >
          <h1 className="figma-welcome-title" style={{ wordBreak: 'break-word', margin: 0 }}>
            {user.fullName}
          </h1>
        </button>
      </div>

      {/* Role-Aware Action Grid */}
      <div className="figma-action-grid" style={{ boxSizing: 'border-box' }}>
        {actionCards.map((card) => {
          const IconComponent = card.icon;
          return (
            <button
              key={card.id}
              type="button"
              className="figma-action-card"
              style={{ position: 'relative', boxSizing: 'border-box', minWidth: 0 }}
              onClick={() => onNavigate(card.id)}
            >
              {typeof card.count === 'number' && (
                <span
                  data-testid={`dashboard-count-${card.id}`}
                  style={{
                    position: 'absolute',
                    top: '8px',
                    right: '8px',
                    minWidth: '20px',
                    height: '20px',
                    padding: '0 6px',
                    borderRadius: '999px',
                    background: card.count > 0 ? '#F4EFEB' : '#F5F5F7',
                    color: card.count > 0 ? '#9E743F' : '#686869',
                    fontSize: '11px',
                    fontWeight: 700,
                    display: 'inline-flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    boxSizing: 'border-box',
                  }}
                >
                  {card.count}
                </span>
              )}
              <div className="figma-card-icon-wrap">
                <IconComponent size={20} strokeWidth={2} />
              </div>
              <span style={{ wordBreak: 'break-word', maxWidth: '100%' }}>{card.label}</span>
            </button>
          );
        })}
      </div>
    </div>
  );
};
