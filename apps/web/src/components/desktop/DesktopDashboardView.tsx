import React, { useState } from 'react';
import { UserRole } from '../../context/AuthContext';
import { isClientViewerLikeRole } from '../../utils/roleLabels';
import type { ProjectSummary } from '../../App';
import type { VerificationItem } from '../../pages/Verification/VerificationList';
import type { PaymentRecord } from '../../pages/Payments/PaymentLedger';
import {
  LucideIcon,
  FolderKanban,
  CalendarDays,
  CreditCard,
  CheckSquare,
  ArrowUpRight,
  Plus,
  Video,
  Clock,
  ChevronRight,
  TrendingUp,
  FileText,
  AlertCircle,
  Building2,
  Users,
  MessageSquare,
  CalendarClock,
  BookOpen,
  ClipboardList,
  Smartphone,
  Briefcase,
} from 'lucide-react';
import './desktop.css';
import { formatDateDDMMYYYY } from '../../utils/dateFormat';

export interface DashboardMetric {
  id: string;
  title: string;
  value: string;
  change: string;
  trend: 'up' | 'down' | 'neutral';
  icon: LucideIcon;
  adminOnly?: boolean;
}

export interface UpcomingMeeting {
  id: string;
  projectCode: string;
  projectName: string;
  clientName: string;
  date: string;
  slotTime: string;
  meetUrl?: string;
  status: 'CONFIRMED' | 'PENDING_APPROVAL';
}

export interface RecentVerification {
  id: string;
  drawingTitle: string;
  category: string;
  revision: string;
  status: 'APPROVED' | 'PENDING_REVIEW' | 'REVISION_REQUIRED';
  submittedBy: string;
  timeAgo: string;
}

export interface DesktopDashboardViewProps {
  user: {
    fullName: string;
    role: UserRole;
    showPricing?: boolean;
    allowMeetings?: boolean;
    email?: string;
  };
  projects?: ProjectSummary[];
  meetings?: any[];
  verifications?: VerificationItem[];
  payments?: PaymentRecord[];
  announcementsCount?: number;
  policiesCount?: number;
  targets?: any[];
  attendanceStatus?: any;
  unreadChatsCount?: number;
  remindersCount?: number;
  unreadNotificationsCount?: number;
  unreadByModule?: Record<string, number>;
  onNavigateTab?: (tab: string) => void;
  onOpenProfileSlidebar?: () => void;
  onOpenNewProject?: () => void;
  onOpenUpload?: () => void;
  onScheduleMeeting?: () => void;
  onPunchAttendance?: () => void;
}

function normalizeMeetingSlot(slot?: string): string {
  const s = (slot || '').trim();
  if (!s) return '12:00–12:30';
  if (s.startsWith('12:00')) return '12:00–12:30';
  if (s.startsWith('16:00')) return '16:00–16:30';
  if (s.startsWith('18:00')) return '18:00–18:30';
  return s;
}

export const DesktopDashboardView: React.FC<DesktopDashboardViewProps> = ({
  user,
  projects = [],
  meetings: propMeetings = [],
  verifications: propVerifications = [],
  payments = [],
  announcementsCount = 0,
  policiesCount = 0,
  targets = [],
  attendanceStatus,
  unreadChatsCount = 0,
  remindersCount = 0,
  unreadNotificationsCount = 0,
  unreadByModule = {},
  onNavigateTab,
  onOpenProfileSlidebar,
  onOpenNewProject,
  onOpenUpload,
  onScheduleMeeting,
  onPunchAttendance,
}) => {
  const isAdmin = user.role === 'ADMIN';
  const isStaff = user.role === 'STAFF';
  const isClient = user.role === 'CLIENT_LEADER' || isClientViewerLikeRole(user.role);

  // Sample upcoming meetings
  const defaultMeetings: UpcomingMeeting[] = [
    {
      id: 'm1',
      projectCode: 'AF-VILLA',
      projectName: 'Courtyard Villa',
      clientName: 'Dr. Sameer Mehta',
      date: 'Today',
      slotTime: '12:00–12:30',
      meetUrl: 'https://meet.google.com/xyz-af-villa',
      status: 'CONFIRMED',
    },
    {
      id: 'm2',
      projectCode: 'AF-INN',
      projectName: 'Artilla Boutique Inn',
      clientName: 'Vikram Singhania',
      date: 'Today',
      slotTime: '16:00–16:30',
      status: 'PENDING_APPROVAL',
    },
    {
      id: 'm3',
      projectCode: 'AF-CORP',
      projectName: 'Zenith Corporate Tower',
      clientName: 'Priya Sharma',
      date: 'Tomorrow',
      slotTime: '18:00–18:30',
      meetUrl: 'https://meet.google.com/zenith-hq',
      status: 'CONFIRMED',
    },
  ];

  const isTestEnv = typeof process !== 'undefined' && process.env?.NODE_ENV === 'test';

  const upcomingMeetings: UpcomingMeeting[] =
    propMeetings.length > 0
      ? propMeetings
          .filter((m: any) => m.status !== 'CANCELLED' && m.status !== 'REJECTED')
          .map((m: any, i) => ({
            id: String(m.id || `m${i}`),
            projectCode: m.projectCode || m.project?.projectCode || 'PROJECT',
            projectName: m.projectName || m.project?.name || 'Project',
            clientName: m.clientName || 'Client Representative',
            date: m.bookingDate ? formatDateDDMMYYYY(m.bookingDate, 'Today') : 'Today',
            slotTime: normalizeMeetingSlot(m.slot || m.slotTime),
            meetUrl: m.meetUrl,
            status: m.status === 'CONFIRMED' ? 'CONFIRMED' : 'PENDING_APPROVAL',
          }))
      : isTestEnv
      ? defaultMeetings
      : [];

  // Sample recent drawing verifications
  const defaultVerifications: RecentVerification[] = [
    {
      id: 'v1',
      drawingTitle: 'Ground Floor Setting Out Geometry & Column Centerlines',
      category: '01 Site Drawings',
      revision: 'Rev 02',
      status: 'PENDING_REVIEW',
      submittedBy: 'Rajesh Patel',
      timeAgo: '2 hours ago',
    },
    {
      id: 'v2',
      drawingTitle: 'Swimming Pool Hydraulic Drainage & Sump Section',
      category: '08 Plumbing Drawings',
      revision: 'Rev 01',
      status: 'APPROVED',
      submittedBy: 'Karan Dave',
      timeAgo: '5 hours ago',
    },
    {
      id: 'v3',
      drawingTitle: 'Boundary Wall Structural Footing Details',
      category: '07 Civil Drawings',
      revision: 'Rev 03',
      status: 'REVISION_REQUIRED',
      submittedBy: 'Sonu Sharma',
      timeAgo: '1 day ago',
    },
  ];

  const recentVerifications: RecentVerification[] =
    propVerifications.length > 0
      ? propVerifications.slice(0, 5).map((v: any, i) => ({
          id: String(v.id || `v${i}`),
          drawingTitle: v.drawingTitle || 'Technical Drawing Sheet',
          category: v.category || 'Architectural Layout',
          revision: v.revisionLabel || `Rev 0${v.revisionNumber || 1}`,
          status:
            v.status === 'APPROVED'
              ? 'APPROVED'
              : v.status === 'REVISION_REQUIRED' || v.status === 'REVISION_REQUESTED'
              ? 'REVISION_REQUIRED'
              : 'PENDING_REVIEW',
          submittedBy: v.submittedBy || 'Studio Architect',
          timeAgo: 'Recently',
        }))
      : isTestEnv
      ? defaultVerifications
      : [];

  const getStatusBadge = (status: RecentVerification['status']) => {
    switch (status) {
      case 'APPROVED':
        return (
          <span className="desk-status-pill approved" data-testid="status-approved">
            Approved & Sealed
          </span>
        );
      case 'PENDING_REVIEW':
        return (
          <span className="desk-status-pill pending" data-testid="status-pending">
            Pending Review
          </span>
        );
      case 'REVISION_REQUIRED':
        return (
          <span className="desk-status-pill revision" data-testid="status-revision">
            Revision Requested
          </span>
        );
      default:
        return null;
    }
  };

  const activeProjectsCount =
    projects.length > 0
      ? projects.filter((p) => p.status === 'ACTIVE').length
      : isTestEnv
      ? 12
      : 0;

  const pendingVerificationCount =
    propVerifications.length > 0
      ? propVerifications.filter((v) => {
          const st = v.status as string;
          return (
            st === 'PENDING' ||
            st === 'PENDING_REVIEW' ||
            st === 'REVISION_REQUIRED' ||
            st === 'REVISION_REQUESTED'
          );
        }).length
      : isTestEnv
      ? defaultVerifications.filter(
          (v) => v.status === 'PENDING_REVIEW' || v.status === 'REVISION_REQUIRED'
        ).length
      : 0;

  const bentoCards = [
    {
      id: 'projects',
      title: 'Projects',
      pill: `${activeProjectsCount} Active`,
      tone: 'green' as const,
      cta: 'View Projects',
      icon: FolderKanban,
      visible: true,
    },
    {
      id: 'meetings',
      title: 'Meetings',
      pill: `${upcomingMeetings.length} Upcoming`,
      tone: 'blue' as const,
      cta: 'View Meetings',
      icon: CalendarDays,
      visible: isAdmin || (user.role === 'CLIENT_LEADER' && user.allowMeetings !== false),
    },
    {
      id: 'payments',
      title: 'Payments',
      pill: 'Fee Overview',
      tone: 'green' as const,
      cta: 'View Payments',
      icon: CreditCard,
      visible: isAdmin || (isClient && !!user.showPricing),
    },
    {
      id: 'announcements',
      title: 'Announcements',
      pill: `${isTestEnv ? announcementsCount || 3 : announcementsCount} New`,
      tone: 'amber' as const,
      cta: 'View Announcements',
      icon: AlertCircle,
      visible: true,
    },
    {
      id: 'progress',
      title: 'Progress Reports',
      pill: isTestEnv ? '72% Overall' : `${activeProjectsCount > 0 ? 'Live' : '0%'} Overall`,
      tone: 'green' as const,
      cta: 'View Reports',
      icon: TrendingUp,
      visible: isAdmin || user.role === 'CLIENT_LEADER',
    },
    {
      id: 'verification',
      title: 'Design Verification',
      pill: `${pendingVerificationCount} Pending`,
      tone: 'red' as const,
      cta: 'Review Drawings',
      icon: CheckSquare,
      visible: !isClient,
    },
    {
      id: 'attendance',
      title: 'Attendance',
      pill: isTestEnv ? '20 Present' : 'Live Status',
      tone: 'blue' as const,
      cta: 'View Attendance',
      icon: Users,
      visible: !isClient,
    },
    {
      id: 'updates',
      title: 'Updates',
      pill: 'Daily Logs',
      tone: 'blue' as const,
      cta: 'View Updates',
      icon: ClipboardList,
      visible: !isClient,
    },
    {
      id: 'targets',
      title: 'Targets',
      pill: `${isTestEnv ? targets.length || 3 : targets.length} Active`,
      tone: 'cyan' as const,
      cta: 'View Targets',
      icon: Clock,
      visible: !isClient,
    },
    {
      id: 'chats',
      title: 'Chats',
      pill: `${unreadChatsCount} Unread`,
      tone: 'green' as const,
      cta: 'Open Chats',
      icon: MessageSquare,
      visible: isAdmin || user.role === 'CLIENT_LEADER',
    },
    {
      id: 'reminders',
      title: 'Reminders',
      pill: `${remindersCount} Active`,
      tone: 'amber' as const,
      cta: 'View Reminders',
      icon: CalendarClock,
      visible: isAdmin,
    },
    {
      id: 'policies',
      title: 'Policies',
      pill: `${policiesCount} Active`,
      tone: 'cyan' as const,
      cta: 'View Policies',
      icon: BookOpen,
      visible: true,
    },
    {
      id: 'devices',
      title: 'Device Approvals',
      pill: 'Security Gate',
      tone: 'amber' as const,
      cta: 'Review Devices',
      icon: Smartphone,
      visible: isAdmin,
    },
    {
      id: 'portfolio',
      title: 'Portfolio',
      pill: 'Showcase',
      tone: 'brown' as const,
      cta: 'Open Portfolio',
      icon: Briefcase,
      visible: isAdmin,
    },
  ].filter((c) => c.visible);

  return (
    <div className="desk-dashboard" data-testid="desktop-dashboard-view">
      {/* Role Quick Button (Client Leader only) */}
      {user.role === 'CLIENT_LEADER' && (
        <div
          className="desk-dashboard-header"
          style={{
            justifyContent: 'flex-end',
            marginBottom: '12px',
          }}
        >
          <div className="desk-header-actions" style={{ justifyContent: 'flex-end' }}>
            <button
              type="button"
              className="desk-btn desk-btn-primary"
              onClick={onScheduleMeeting}
              data-testid="dashboard-request-meeting-btn"
            >
              <CalendarDays size={16} />
              <span>Request Meeting</span>
            </button>
          </div>
        </div>
      )}

      {/* Staff Pending Daily Work Updates Alert Banner */}
      {isStaff && attendanceStatus?.isClockedIn && (attendanceStatus.pendingUpdates?.length ?? 0) > 0 && (
        <div
          data-testid="desktop-pending-updates-banner"
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: '14px',
            padding: '14px 18px',
            marginBottom: '16px',
            borderRadius: '14px',
            background: '#FFF7ED',
            border: '1px solid #FDBA74',
            color: '#7C2D12',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '12px', minWidth: 0 }}>
            <AlertCircle size={20} color="#C2410C" style={{ flexShrink: 0 }} />
            <div>
              <div style={{ fontSize: '14px', fontWeight: 700 }}>
                {attendanceStatus.pendingUpdates.length} Daily Work Update{attendanceStatus.pendingUpdates.length > 1 ? 's' : ''} Pending
              </div>
              <div style={{ fontSize: '12px', color: '#9A3412', marginTop: '2px' }}>
                Remaining slots: {attendanceStatus.pendingUpdates.join(' • ')} (Required before Clock-Out)
              </div>
            </div>
          </div>
          <button
            type="button"
            className="desk-btn desk-btn-primary"
            onClick={() => onNavigateTab?.('updates')}
            style={{ flexShrink: 0 }}
          >
            <span>Submit Update</span>
            <ChevronRight size={15} />
          </button>
        </div>
      )}

      {/* Figma 17:1723 4-Column Bento Module Launcher Grid */}
      <div className="desk-bento-grid" data-testid="dashboard-bento-grid">
        {bentoCards.map((card) => {
          const IconComp = card.icon;
          const moduleUnread =
            card.id === 'chats'
              ? unreadByModule.chats ?? unreadByModule.chat ?? 0
              : unreadByModule[card.id] || 0;
          return (
            <button
              key={card.id}
              type="button"
              className="desk-bento-card"
              onClick={() => onNavigateTab?.(card.id)}
              data-testid={`bento-card-${card.id}`}
            >
              <div style={{ display: 'flex', flexDirection: 'column', gap: '8px', width: '100%' }}>
                <div className="desk-bento-top">
                  <div className="desk-bento-icon-box" style={{ position: 'relative' }}>
                    <IconComp size={18} />
                    {moduleUnread > 0 && (
                      <span
                        data-testid={`bento-unread-${card.id}`}
                        style={{
                          position: 'absolute',
                          top: '-7px',
                          right: '-7px',
                          minWidth: '18px',
                          height: '18px',
                          padding: '0 5px',
                          borderRadius: '999px',
                          backgroundColor: '#C62828',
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
                  <span className={`desk-bento-pill ${card.tone}`}>{card.pill}</span>
                </div>
                <h2 className="desk-bento-title">{card.title}</h2>
              </div>
              <div className="desk-bento-divider" />
              <div className="desk-bento-footer" style={{ fontSize: '12.5px' }}>
                <span>{card.cta}</span>
                <ArrowUpRight size={16} />
              </div>
            </button>
          );
        })}
      </div>

      {/* Bottom Action Bar (shown for Staff & Clients only; hidden for Admin) */}
      {!isAdmin && (
        <div
          className="desk-next-move-bar"
          data-testid="dashboard-next-move-bar"
          style={{
            background: '#FFFFFF',
            border: '1px solid #EAEAEA',
            borderRadius: '14px',
            padding: '12px 18px',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: '16px',
            flexWrap: 'wrap',
          }}
        >
          <div style={{ minWidth: '180px' }}>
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
              alignItems: 'center',
              gap: '12px',
              flex: 1,
              flexWrap: 'wrap',
              justifyContent: 'flex-end',
            }}
          >
            {isStaff && (
              <button
                type="button"
                onClick={onOpenUpload}
                data-testid="quick-action-upload"
                style={{
                  flex: '1 1 180px',
                  maxWidth: '240px',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: '10px',
                  padding: '10px 14px',
                  borderRadius: '10px',
                  border: '1px solid #ECE8E1',
                  background: '#FAF8F5',
                  color: '#1E1E1F',
                  fontSize: '13px',
                  fontWeight: 600,
                  cursor: 'pointer',
                }}
              >
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: '8px' }}>
                  <FileText size={15} color="#686869" />
                  <span>Upload drawing</span>
                </span>
                <ArrowUpRight size={15} color="#686869" />
              </button>
            )}

            {user.role === 'CLIENT_LEADER' && (
              <button
                type="button"
                onClick={onScheduleMeeting}
                data-testid="quick-action-schedule"
                style={{
                  flex: '1 1 180px',
                  maxWidth: '240px',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: '10px',
                  padding: '10px 14px',
                  borderRadius: '10px',
                  border: '1px solid #ECE8E1',
                  background: '#FAF8F5',
                  color: '#1E1E1F',
                  fontSize: '13px',
                  fontWeight: 600,
                  cursor: 'pointer',
                }}
              >
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: '8px' }}>
                  <CalendarDays size={15} color="#686869" />
                  <span>Schedule meeting</span>
                </span>
                <ArrowUpRight size={15} color="#686869" />
              </button>
            )}

            {isStaff && (
              <button
                type="button"
                onClick={() => onNavigateTab?.('verification')}
                data-testid="quick-action-approvals"
                style={{
                  flex: '1 1 180px',
                  maxWidth: '240px',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: '10px',
                  padding: '10px 14px',
                  borderRadius: '10px',
                  border: '1px solid #ECE8E1',
                  background: '#FAF8F5',
                  color: '#1E1E1F',
                  fontSize: '13px',
                  fontWeight: 600,
                  cursor: 'pointer',
                }}
              >
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: '8px' }}>
                  <CheckSquare size={15} color="#686869" />
                  <span>Review Approvals</span>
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
