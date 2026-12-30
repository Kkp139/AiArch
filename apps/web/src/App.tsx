import React, { useState, useEffect, useCallback, useRef, useMemo } from 'react';
import { AuthProvider, useAuth, UserRole } from './context/AuthContext';
import { isClientViewerLikeRole } from './utils/roleLabels';
import { LoginPage } from './pages/Auth/LoginPage';
import { ResponsiveShell } from './components/layout/ResponsiveShell';
import { InAppNotificationItem } from './components/layout/Shell';

// Desktop Components (Figma: 0:1)
import { DesktopDashboardView } from './components/desktop/DesktopDashboardView';
import {
  DesktopProjectsView,
  DesktopCreateProjectView,
  MobileProjectsView,
  MobileProjectDetailView,
  MobileDrawingFolderView,
  MobileDrawingSheetModal,
  MobileCreateProjectModal,
  DrawingItem,
} from './components/shared/UnifiedProjectsView';
import { useResponsive } from './hooks/useResponsive';
import { useAppHistory } from './hooks/useAppHistory';
import { dispatchRealtimeSync, RealtimeSyncDetail } from './hooks/useRealtimeSync';
import { UnifiedProgressReportView } from './components/shared/UnifiedProgressReportView';
import { UnifiedMeetingsView, ScheduledMeeting } from './components/shared/UnifiedMeetingsView';
import { UnifiedPaymentsView } from './components/shared/UnifiedPaymentsView';
import { UnifiedVerificationView, VerificationItem } from './components/shared/UnifiedVerificationView';
import { UnifiedAttendanceView } from './components/shared/UnifiedAttendanceView';
import { UnifiedTargetsView } from './components/shared/UnifiedTargetsView';
import { UnifiedChatView, ChatMessageItem } from './components/shared/UnifiedChatView';
import { UnifiedRemindersView } from './components/shared/UnifiedRemindersView';
import { UnifiedSettingsView, GovernanceTab } from './components/shared/UnifiedSettingsView';
import { PortfolioView } from './components/shared/PortfolioView';
import { UnifiedAnnouncementsView } from './components/shared/UnifiedAnnouncementsView';

// Mobile Components (Figma: 5:2)
import { MobileDashboard } from './components/mobile/MobileDashboard';
// Projects & Drawings views imported from UnifiedProjectsView above
import { MobileNotificationsSheet } from './components/mobile/MobileNotificationsSheet';
import { MobileChangePasswordModal } from './components/mobile/MobileChangePasswordModal';
import { MobileMoreMenu } from './components/mobile/MobileMoreMenu';
// Settings, Users & Activity views imported from UnifiedSettingsView above
// UnifiedMeetingsView imported above for both Desktop and Mobile
// UnifiedPaymentsView imported above for both Desktop and Mobile
// UnifiedVerificationView imported above for both Desktop and Mobile
// UnifiedAttendanceView imported above for both Desktop and Mobile
// UnifiedChatView imported above for both Desktop and Mobile
// UnifiedAnnouncementsView imported above for both Desktop and Mobile
// UnifiedTargetsView imported above for both Desktop and Mobile
// UnifiedRemindersView imported above for both Desktop and Mobile
// UnifiedProgressReportView imported above for both Desktop and Mobile
import { UnifiedDeviceApprovalsView } from './components/shared/UnifiedDeviceApprovalsView';
import { MobileProfileView } from './components/mobile/MobileProfileView';
import { MobileAboutAppView } from './components/mobile/MobileAboutAppView';
import { MobileHelpSupportView } from './components/mobile/MobileHelpSupportView';

// Modals & PWA
import { AdminUserManagementModal } from './components/AdminUserManagementModal';
import { PwaInstallPrompt } from './components/pwa/PwaInstallPrompt';
import { PwaOfflineBanner } from './components/pwa/PwaOfflineBanner';
import { NotificationToastContainer } from './components/common/NotificationToastContainer';
import { computeUnreadByModule } from './utils/notificationModules';
import { initNotificationSoundUnlock, playNotificationChime } from './utils/notificationSound';
import { initGlobalNetworkLoading } from './utils/networkLoading';
import { GlobalLoadingOverlay } from './components/shared/GlobalLoadingOverlay';
import { ToastBanner } from './components/shared/ToastBanner';
import {
  parseVaultDeepLinkUrl,
  validateVaultDeepLinkAccess,
  type VaultDeepLinkTarget,
} from './utils/deepLink';
import { subscribeUserToPush } from './pwa/registerServiceWorker';
import { io, Socket } from 'socket.io-client';

export interface ProjectSummary {
  id: string;
  projectCode: string;
  name: string;
  category: string;
  siteLocation: string;
  status: string;
  totalAgreedFee: number;
  advancePaymentReceived: number;
  allowClientDownloads: string;
  showPricingClientLeader: boolean;
  showPricingClientViewer: boolean;
  allowClientMeetings: boolean;
  documentCount: number;
  folderCount: number;
  completionPercentage: number;
  populatedFolders: number;
  assignedUserIds?: string[];
}

export interface PaymentRecord {
  id: string;
  projectId?: string;
  projectCode: string;
  projectName?: string;
  milestoneTitle: string;
  amount: number;
  paymentMode: 'CHEQUE' | 'UPI' | 'NEFT_RTGS' | 'CASH';
  status: 'PENDING_CLEARANCE' | 'CONFIRMED';
  referenceNumber?: string;
  bankName?: string;
  recordedBy?: string;
  discrepancyNote?: string;
  createdAt: string;
}

function MainApp() {
  const { user, token, logout } = useAuth();
  const { isDesktop } = useResponsive();

  const NAV_STORAGE_KEY = 'af_design_nav_state';
  const [savedNav] = useState<Record<string, any>>(() => {
    if (typeof window === 'undefined') return {};
    try {
      const raw = window.sessionStorage.getItem('af_design_nav_state');
      return raw ? JSON.parse(raw) : {};
    } catch {
      return {};
    }
  });

  // Navigation State
  const [activeDesktopModule, setActiveDesktopModule] = useState<string>(savedNav.activeDesktopModule || 'dashboard');
  const [desktopSettingsTab, setDesktopSettingsTab] = useState<GovernanceTab>(savedNav.desktopSettingsTab || 'users');
  const [desktopAnnouncementsTab, setDesktopAnnouncementsTab] = useState<'announcements' | 'policies'>(
    savedNav.desktopAnnouncementsTab || 'announcements'
  );
  const [desktopAttendanceMode, setDesktopAttendanceMode] = useState<'attendance' | 'updates'>(
    savedNav.desktopAttendanceMode || 'attendance'
  );

  // Mobile Navigation State
  const [mobileTab, setMobileTab] = useState<string>(savedNav.mobileTab || 'home');
  const [mobileSubModule, setMobileSubModule] = useState<string | null>(savedNav.mobileSubModule ?? null);
  const [mobileProjectStep, setMobileProjectStep] = useState<'list' | 'detail' | 'folder' | 'progress'>(
    savedNav.mobileProjectStep || 'list'
  );
  const [mobileProjectViewMode, setMobileProjectViewMode] = useState<'grid' | 'list'>(
    savedNav.mobileProjectViewMode || 'list'
  );
  const [activePhase, setActivePhase] = useState<'concept' | 'construction' | 'other'>(
    savedNav.activePhase || 'concept'
  );
  const [activeFolderName, setActiveFolderName] = useState<string>(
    savedNav.activeFolderName || '01 Site Drawings & Topographic Layout'
  );
  const [activeFolderCategoryCode, setActiveFolderCategoryCode] = useState<string>('');
  const [activePhaseCode, setActivePhaseCode] = useState<string>('CONCEPT');
  const [activeDrawing, setActiveDrawing] = useState<DrawingItem | null>(null);

  // Global UI State
  const [isNotificationsOpen, setIsNotificationsOpen] = useState(false);
  const [isCreateProjectOpen, setIsCreateProjectOpen] = useState(false);
  const [isOnboardingOpen, setIsOnboardingOpen] = useState(false);
  const [isChangePasswordOpen, setIsChangePasswordOpen] = useState(false);
  const [isProfileSlidebarOpen, setIsProfileSlidebarOpen] = useState(false);
  const [globalSearch, setGlobalSearch] = useState('');
  const [desktopFolderTarget, setDesktopFolderTarget] = useState<{ projectCode: string; categoryCode: string } | null>(null);
  const [desktopDeepLinkTarget, setDesktopDeepLinkTarget] = useState<VaultDeepLinkTarget | null>(null);
  const [mobileDeepLinkPhase, setMobileDeepLinkPhase] = useState<string | null>(null);
  const [mobileDeepLinkSitePhotos, setMobileDeepLinkSitePhotos] = useState(false);
  const [mobileDeepLinkDocId, setMobileDeepLinkDocId] = useState<string | null>(null);
  const [mobileDeepLinkIsOpen, setMobileDeepLinkIsOpen] = useState(false);
  const [mobileDeepLinkNonce, setMobileDeepLinkNonce] = useState(0);
  const [deepLinkToast, setDeepLinkToast] = useState<{ type: 'error' | 'info' | 'success'; message: string } | null>(null);
  const [pendingUrlDeepLink, setPendingUrlDeepLink] = useState<VaultDeepLinkTarget | null>(() => {
    if (typeof window === 'undefined') return null;
    const fromUrl = parseVaultDeepLinkUrl(window.location.href);
    if (fromUrl) {
      try {
        window.sessionStorage.setItem('af_pending_deep_link', JSON.stringify(fromUrl));
      } catch {
        // Ignore storage errors
      }
      return fromUrl;
    }
    try {
      const saved = window.sessionStorage.getItem('af_pending_deep_link');
      return saved ? (JSON.parse(saved) as VaultDeepLinkTarget) : null;
    } catch {
      return null;
    }
  });

  useAppHistory({
    activeDesktopModule,
    mobileTab,
    mobileSubModule,
    mobileProjectStep,
    hasOpenOverlay: Boolean(
      activeDrawing ||
        isProfileSlidebarOpen ||
        isNotificationsOpen ||
        isCreateProjectOpen ||
        isOnboardingOpen ||
        isChangePasswordOpen
    ),
    onCloseTopOverlay: () => {
      if (activeDrawing) setActiveDrawing(null);
      else if (isChangePasswordOpen) setIsChangePasswordOpen(false);
      else if (isOnboardingOpen) setIsOnboardingOpen(false);
      else if (isCreateProjectOpen) setIsCreateProjectOpen(false);
      else if (isNotificationsOpen) setIsNotificationsOpen(false);
      else if (isProfileSlidebarOpen) setIsProfileSlidebarOpen(false);
    },
    onRestoreSnapshot: (snap) => {
      setActiveDrawing(null);
      setActiveDesktopModule(snap.activeDesktopModule);
      setMobileTab(snap.mobileTab);
      setMobileSubModule(snap.mobileSubModule);
      setMobileProjectStep(snap.mobileProjectStep);
    },
  });

  // Live Database Collections
  const [projects, setProjects] = useState<ProjectSummary[]>([]);
  const [projectsLoaded, setProjectsLoaded] = useState(false);
  const [selectedProjectCode, setSelectedProjectCode] = useState<string>(savedNav.selectedProjectCode || '');

  useEffect(() => {
    if (typeof window === 'undefined') return;
    try {
      if (!token) {
        setProjects([]);
        setProjectsLoaded(false);
        window.sessionStorage.removeItem(NAV_STORAGE_KEY);
        return;
      }
      window.sessionStorage.setItem(
        NAV_STORAGE_KEY,
        JSON.stringify({
          activeDesktopModule,
          desktopSettingsTab,
          desktopAnnouncementsTab,
          desktopAttendanceMode,
          mobileTab,
          mobileSubModule,
          mobileProjectStep,
          mobileProjectViewMode,
          activePhase,
          activeFolderName,
          selectedProjectCode,
        })
      );
    } catch {
      // Ignore storage errors
    }
  }, [
    token,
    activeDesktopModule,
    desktopSettingsTab,
    desktopAnnouncementsTab,
    desktopAttendanceMode,
    mobileTab,
    mobileSubModule,
    mobileProjectStep,
    mobileProjectViewMode,
    activePhase,
    activeFolderName,
    selectedProjectCode,
  ]);
  const [verifications, setVerifications] = useState<VerificationItem[]>([]);
  const [payments, setPayments] = useState<PaymentRecord[]>([]);
  const [meetings, setMeetings] = useState<ScheduledMeeting[]>([]);
  const [chatMessagesByProject, setChatMessagesByProject] = useState<Record<string, ChatMessageItem[]>>({});
  const [chatHistoryError, setChatHistoryError] = useState<{ code: string; message: string } | null>(null);
  const chatThreadKey = JSON.stringify([user?.id, selectedProjectCode]);
  const chatMessages = chatMessagesByProject[chatThreadKey] ?? [];
  const chatLoadError = chatHistoryError?.code === selectedProjectCode ? chatHistoryError.message : undefined;
  const [notifications, setNotifications] = useState<InAppNotificationItem[]>([]);
  const [unreadCount, setUnreadCount] = useState<number>(0);
  const [toastQueue, setToastQueue] = useState<InAppNotificationItem[]>([]);
  const knownNotificationIdsRef = useRef<Set<string>>(new Set());
  const isInitialNotifLoadRef = useRef<boolean>(true);
  const unreadByModule = useMemo(() => computeUnreadByModule(notifications), [notifications]);
  const [attendanceStatus, setAttendanceStatus] = useState<any>(null);
  const [targets, setTargets] = useState<any[]>([]);
  const [announcementsCount, setAnnouncementsCount] = useState(0);
  const [policiesCount, setPoliciesCount] = useState(0);
  const [remindersCount, setRemindersCount] = useState(0);

  const socketRef = useRef<Socket | null>(null);
  const socketConnectedRef = useRef(false);

  const getAuthHeaders = useCallback((): Record<string, string> => {
    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
    };
    if (token) {
      headers['Authorization'] = `Bearer ${token}`;
    }
    return headers;
  }, [token]);

  // Fetch Projects
  const fetchProjects = useCallback(async () => {
    try {
      const res = await fetch('/api/projects', { headers: getAuthHeaders() });
      if (res.ok) {
        const data = await res.json();
        if (Array.isArray(data)) {
          setProjects(data);
          setProjectsLoaded(true);
          if (data.length > 0 && !data.some((p: ProjectSummary) => p.projectCode === selectedProjectCode)) {
            setMobileProjectStep('list');
            setSelectedProjectCode(data[0].projectCode);
          } else if (data.length === 0) {
            setMobileProjectStep('list');
            setSelectedProjectCode('');
          }
        }
      }
    } catch (err) {
      console.error('Failed to load projects', err);
    } finally {
      setProjectsLoaded(true);
    }
  }, [getAuthHeaders, selectedProjectCode]);

  // Fetch Verifications
  const fetchVerifications = useCallback(async () => {
    if (!user || (user.role !== 'ADMIN' && user.role !== 'STAFF')) return;
    try {
      const res = await fetch('/api/verification/list', { headers: getAuthHeaders() });
      if (res.ok) {
        const data = await res.json();
        if (Array.isArray(data)) setVerifications(data);
      }
    } catch (err) {
      console.error('Failed to load verifications', err);
    }
  }, [getAuthHeaders, user]);

  // Fetch Payments
  const fetchPayments = useCallback(async () => {
    if (!user || user.role === 'STAFF') return;
    if (user.role !== 'ADMIN' && !selectedProjectCode) return;
    if (isClientViewerLikeRole(user.role) || user.role === 'CLIENT_LEADER') {
      const activeProj = projects.find((p) => p.projectCode === selectedProjectCode);
      const allowedByProject = activeProj
        ? user.role === 'CLIENT_LEADER'
          ? activeProj.showPricingClientLeader !== false
          : activeProj.showPricingClientViewer === true
        : Boolean(user.showPricing);
      if (!user.showPricing || !allowedByProject) {
        setPayments([]);
        return;
      }
    }
    try {
      const url = user.role === 'ADMIN'
        ? '/api/payments'
        : `/api/payments/project/${encodeURIComponent(selectedProjectCode)}`;
      const res = await fetch(url, { headers: getAuthHeaders() });
      if (res.ok) {
        const data = await res.json();
        if (Array.isArray(data)) setPayments(data);
      }
    } catch (err) {
      console.error('Failed to load payments', err);
    }
  }, [getAuthHeaders, user, selectedProjectCode, projects]);

  useEffect(() => {
    if (user && user.role !== 'STAFF' && selectedProjectCode) {
      fetchPayments();
    }
  }, [user, selectedProjectCode, fetchPayments]);

  // Fetch Meetings
  const fetchMeetings = useCallback(async () => {
    if (!user || user.role === 'STAFF' || isClientViewerLikeRole(user.role)) return;
    try {
      const url = user.role === 'ADMIN'
        ? '/api/meetings'
        : `/api/meetings?projectCode=${encodeURIComponent(selectedProjectCode)}`;
      const res = await fetch(url, { headers: getAuthHeaders() });
      if (res.ok) {
        const data = await res.json();
        if (Array.isArray(data)) setMeetings(data);
      }
    } catch (err) {
      console.error('Failed to load meetings', err);
    }
  }, [getAuthHeaders, user, selectedProjectCode]);

  // Fetch Attendance
  const fetchAttendance = useCallback(async () => {
    if (!user || (user.role !== 'ADMIN' && user.role !== 'STAFF')) return;
    try {
      const res = await fetch('/api/attendance/status', { headers: getAuthHeaders() });
      if (res.ok) {
        const data = await res.json();
        setAttendanceStatus(data);
      }
    } catch (err) {
      console.error('Failed to load attendance status', err);
    }
  }, [getAuthHeaders, user]);

  // Fetch Targets
  const fetchTargets = useCallback(async () => {
    if (!user || (user.role !== 'ADMIN' && user.role !== 'STAFF')) return;
    try {
      const res = await fetch('/api/targets', { headers: getAuthHeaders() });
      if (res.ok) {
        const data = await res.json();
        if (Array.isArray(data)) setTargets(data);
      }
    } catch (err) {
      console.error('Failed to load targets', err);
    }
  }, [getAuthHeaders, user]);

  // Fetch Chat Messages
  const fetchChat = useCallback(async (signal: AbortSignal) => {
    if (!selectedProjectCode) return;
    try {
      const res = await fetch(`/api/chat/projects/${encodeURIComponent(selectedProjectCode)}/messages`, {
        headers: getAuthHeaders(), signal,
      });
      if (!res.ok) {
        const error = await res.json().catch(() => null);
        throw new Error(error?.error || 'Unable to load chat messages.');
      }
      const data = await res.json();
      if (!Array.isArray(data)) throw new Error('Invalid chat history response.');
      if (signal.aborted) return;
      setChatHistoryError(null);
      setChatMessagesByProject((previous) => {
        const messages = new Map<string, ChatMessageItem>(data.map((message) => [message.id, message]));
        for (const message of previous[chatThreadKey] ?? []) {
          const saved = messages.get(message.id);
          messages.set(message.id, saved ? { ...saved, attachmentName: message.attachmentName ?? saved.attachmentName } : message);
        }
        return { ...previous, [chatThreadKey]: [...messages.values()] };
      });
    } catch (error) {
      if (!signal.aborted) setChatHistoryError({
        code: selectedProjectCode,
        message: error instanceof Error ? error.message : 'Unable to load chat messages.',
      });
    }
  }, [getAuthHeaders, selectedProjectCode, chatThreadKey]);

  const chatIsOpen = activeDesktopModule === 'chats' || mobileSubModule === 'chat';
  useEffect(() => {
    if (!chatIsOpen || !selectedProjectCode || (user?.role !== 'ADMIN' && user?.role !== 'CLIENT_LEADER')) return;
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout>;
    const scheduleNext = () => {
      if (!controller.signal.aborted) {
        timer = setTimeout(poll, 10000);
      }
    };
    const poll = async () => {
      if (!socketConnectedRef.current) {
        await fetchChat(controller.signal);
      }
      scheduleNext();
    };
    void fetchChat(controller.signal).then(scheduleNext);
    return () => {
      controller.abort();
      clearTimeout(timer);
    };
  }, [chatIsOpen, fetchChat, selectedProjectCode, user?.role, user?.id]);

  const selectedProjectCodeRef = useRef<string>(selectedProjectCode);
  selectedProjectCodeRef.current = selectedProjectCode;

  // Keep active project chat room joined on thread switch
  useEffect(() => {
    if (socketRef.current && socketConnectedRef.current && selectedProjectCode) {
      socketRef.current.emit('join_project_room', { projectId: selectedProjectCode });
    }
  }, [selectedProjectCode]);

  useEffect(() => {
    knownNotificationIdsRef.current = new Set();
    isInitialNotifLoadRef.current = true;
    setToastQueue([]);
  }, [user?.id]);

  useEffect(() => {
    return initNotificationSoundUnlock();
  }, []);

  // Fetch Notifications
  const fetchNotifications = useCallback(async () => {
    if (!user) return;
    try {
      const res = await fetch('/api/notifications', { headers: getAuthHeaders() });
      if (res.ok) {
        const data = await res.json();
        const list: InAppNotificationItem[] = Array.isArray(data.notifications)
          ? data.notifications
          : Array.isArray(data)
            ? data
            : [];

        if (isInitialNotifLoadRef.current) {
          for (const n of list) {
            knownNotificationIdsRef.current.add(n.id);
          }
          isInitialNotifLoadRef.current = false;
        } else {
          const freshUnread: InAppNotificationItem[] = [];
          for (const n of list) {
            if (!knownNotificationIdsRef.current.has(n.id)) {
              knownNotificationIdsRef.current.add(n.id);
              if (!n.isRead) {
                freshUnread.push(n);
              }
            }
          }
          if (freshUnread.length > 0) {
            setToastQueue((prev) => [...freshUnread, ...prev].slice(0, 8));
            playNotificationChime();
          }
        }

        setNotifications(list);
        setUnreadCount(typeof data.unreadCount === 'number' ? data.unreadCount : list.filter((n: any) => !n.isRead).length);
      }
    } catch (err) {
      console.error('Failed to load notifications', err);
    }
  }, [getAuthHeaders, user]);

  // Fetch Counts for Bento & Sidebar
  const fetchCounts = useCallback(async () => {
    if (!user) return;
    try {
      const [annRes, polRes, remRes] = await Promise.allSettled([
        fetch('/api/announcements', { headers: getAuthHeaders() }),
        fetch('/api/policies', { headers: getAuthHeaders() }),
        user.role === 'ADMIN' ? fetch('/api/reminders', { headers: getAuthHeaders() }) : Promise.resolve(null),
      ]);
      if (annRes.status === 'fulfilled' && annRes.value && annRes.value.ok) {
        const d = await annRes.value.json();
        if (Array.isArray(d)) setAnnouncementsCount(d.length);
      }
      if (polRes.status === 'fulfilled' && polRes.value && polRes.value.ok) {
        const d = await polRes.value.json();
        if (Array.isArray(d)) setPoliciesCount(d.length);
      }
      if (remRes.status === 'fulfilled' && remRes.value && remRes.value.ok) {
        const d = await remRes.value.json();
        if (Array.isArray(d)) setRemindersCount(d.length);
      }
    } catch {}
  }, [getAuthHeaders, user]);

  // Master Initial Load
  const refreshAllData = useCallback(async () => {
    await Promise.allSettled([
      fetchProjects(),
      fetchVerifications(),
      fetchPayments(),
      fetchMeetings(),
      fetchAttendance(),
      fetchTargets(),
      fetchNotifications(),
      fetchCounts(),
    ]);
  }, [fetchProjects, fetchVerifications, fetchPayments, fetchMeetings, fetchAttendance, fetchTargets, fetchNotifications, fetchCounts]);

  useEffect(() => {
    if (user && token) {
      refreshAllData();
    }
  }, [user?.id, token]);

  // Keep latest fetch callbacks in a ref so Socket.IO stays connected without churning
  const syncRef = useRef({
    fetchProjects,
    fetchVerifications,
    fetchPayments,
    fetchMeetings,
    fetchAttendance,
    fetchTargets,
    fetchNotifications,
    fetchCounts,
    fetchChat,
    refreshAllData,
    chatIsOpen,
  });
  syncRef.current = {
    fetchProjects,
    fetchVerifications,
    fetchPayments,
    fetchMeetings,
    fetchAttendance,
    fetchTargets,
    fetchNotifications,
    fetchCounts,
    fetchChat,
    refreshAllData,
    chatIsOpen,
  };

  // Real-time Socket.io Gateway Setup
  useEffect(() => {
    if (!user || !token) return;

    let socket: Socket | null = null;
    let hasConnectedOnce = false;

    try {
      socket = io({
        auth: { token },
        transports: ['websocket', 'polling'],
      });
      socketRef.current = socket;

      socket.on('connect', () => {
        socketConnectedRef.current = true;
        if (selectedProjectCodeRef.current) {
          socket?.emit('join_project_room', { projectId: selectedProjectCodeRef.current });
        }
        if (hasConnectedOnce) {
          void syncRef.current.refreshAllData();
          dispatchRealtimeSync({ domain: '*' });
        }
        hasConnectedOnce = true;
      });

      socket.on('new_message', (incoming: any) => {
        if (!incoming?.id) return;
        const code = incoming.projectCode || selectedProjectCodeRef.current;
        if (!code) return;
        const key = JSON.stringify([user.id, code]);
        const normalized: ChatMessageItem = {
          id: String(incoming.id),
          senderName: incoming.senderName || 'Studio Member',
          senderRole: incoming.senderRole || 'ADMIN',
          text: incoming.text ?? incoming.messageText ?? '',
          attachmentUrl: incoming.attachmentUrl ?? undefined,
          attachmentName: incoming.attachmentName ?? undefined,
          createdAt: incoming.createdAt || new Date().toISOString(),
        };
        setChatMessagesByProject((previous) => {
          const existing = previous[key] ?? [];
          if (existing.some((m) => m.id === normalized.id)) return previous;
          return { ...previous, [key]: [...existing, normalized] };
        });
      });

      socket.on('disconnect', () => {
        socketConnectedRef.current = false;
      });

      socket.on('notification:new', (notif: InAppNotificationItem) => {
        if (!knownNotificationIdsRef.current.has(notif.id)) {
          knownNotificationIdsRef.current.add(notif.id);
          setNotifications((prev) => [notif, ...prev]);
          setUnreadCount((c) => c + 1);
          if (!notif.isRead) {
            setToastQueue((prev) => [notif, ...prev].slice(0, 8));
            playNotificationChime();
          }
        }
      });

      socket.on('data:updated', (detail: RealtimeSyncDetail) => {
        const s = syncRef.current;
        switch (detail?.domain) {
          case 'verification':
            void s.fetchVerifications();
            break;
          case 'projects':
          case 'documents':
            void s.fetchProjects();
            break;
          case 'payments':
            void s.fetchPayments();
            break;
          case 'meetings':
            void s.fetchMeetings();
            break;
          case 'attendance':
            void s.fetchAttendance();
            break;
          case 'targets':
            void s.fetchTargets();
            break;
          case 'announcements':
          case 'policies':
          case 'reminders':
            void s.fetchCounts();
            break;
          case 'notifications':
            void s.fetchNotifications();
            break;
          case 'chat':
            if (s.chatIsOpen) {
              const ctrl = new AbortController();
              void s.fetchChat(ctrl.signal);
            }
            break;
          default:
            break;
        }
        if (detail) {
          dispatchRealtimeSync(detail);
        }
      });

      // Subscribe to Web Push if VAPID key is configured
      fetch('/api/notifications/vapid-public-key', { headers: getAuthHeaders() })
        .then((r) => r.ok ? r.json() : null)
        .then((data) => {
          if (data?.publicKey) {
            subscribeUserToPush(data.publicKey, getAuthHeaders()).catch(() => {});
          }
        })
        .catch(() => {});
    } catch (e) {
      console.warn('Socket connection skipped:', e);
    }

    // Layer 2 Fallback: Tab-focus / visibility sync + 30s silent background sync
    let lastSyncAt = Date.now();
    const triggerFallbackSync = () => {
      if (document.visibilityState !== 'visible') return;
      const now = Date.now();
      if (now - lastSyncAt < 5000) return;
      lastSyncAt = now;
      void syncRef.current.refreshAllData();
      dispatchRealtimeSync({ domain: '*' });
    };

    const handleVisibility = () => {
      if (document.visibilityState === 'visible') {
        triggerFallbackSync();
      }
    };

    window.addEventListener('focus', triggerFallbackSync);
    document.addEventListener('visibilitychange', handleVisibility);
    const intervalId = window.setInterval(() => {
      if (document.visibilityState === 'visible' && !socketConnectedRef.current) {
        lastSyncAt = Date.now();
        void syncRef.current.refreshAllData();
        dispatchRealtimeSync({ domain: '*' });
      }
    }, 30000);

    return () => {
      socketConnectedRef.current = false;
      socket?.disconnect();
      window.removeEventListener('focus', triggerFallbackSync);
      document.removeEventListener('visibilitychange', handleVisibility);
      window.clearInterval(intervalId);
    };
  }, [user?.id, token, getAuthHeaders]);

  // Notifications handlers
  const handleMarkAllNotificationsRead = async () => {
    try {
      setNotifications((prev) => prev.map((n) => ({ ...n, isRead: true })));
      setUnreadCount(0);
      const res = await fetch('/api/notifications/read-all', {
        method: 'POST',
        headers: getAuthHeaders(),
        body: JSON.stringify({}),
      });
      if (!res.ok) {
        await fetchNotifications();
      }
    } catch (err) {
      console.error('Failed to mark notifications read', err);
      await fetchNotifications();
    }
  };

  const handleNotificationClick = async (notif: InAppNotificationItem) => {
    setIsNotificationsOpen(false);
    try {
      if (!notif.isRead) {
        setNotifications((prev) => prev.map((n) => (n.id === notif.id ? { ...n, isRead: true } : n)));
        setUnreadCount((c) => Math.max(0, c - 1));
        fetch(`/api/notifications/${encodeURIComponent(notif.id)}/read`, {
          method: 'POST',
          headers: getAuthHeaders(),
          body: JSON.stringify({}),
        })
          .then((res) => {
            if (!res.ok) void fetchNotifications();
          })
          .catch(() => {
            void fetchNotifications();
          });
      }

      if (notif.category === 'MEETING' || notif.deepLink === '/meetings') {
        if (user?.role !== 'ADMIN' && user?.role !== 'CLIENT_LEADER') return;
        setActiveDesktopModule('meetings');
        setMobileTab('meetings');
        setMobileSubModule(null);
      } else if (notif.category === 'PAYMENT') {
        setActiveDesktopModule('payments');
        setMobileSubModule('payments');
      } else if (notif.category === 'VERIFICATION') {
        setActiveDesktopModule('verification');
        setMobileSubModule('verification');
      } else if (notif.category === 'CHAT') {
        setActiveDesktopModule('chats');
        setMobileSubModule('chat');
      } else if (notif.category === 'ANNOUNCEMENT') {
        setActiveDesktopModule('announcements');
        setMobileSubModule('announcements');
      } else if (notif.category === 'POLICY') {
        setActiveDesktopModule('policies');
        setMobileSubModule('policies');
      } else if (notif.category === 'TARGET') {
        setActiveDesktopModule('targets');
        setMobileSubModule('targets');
      } else if (notif.category === 'ATTENDANCE') {
        setActiveDesktopModule('attendance');
        setMobileTab('attendance');
        setMobileSubModule(null);
      } else if (notif.category === 'DAILY_UPDATE_RATED') {
        setActiveDesktopModule('updates');
        setDesktopAttendanceMode('updates');
        setMobileSubModule('updates');
      } else if (notif.category === 'PROJECT_UPDATE' || notif.category === 'DOCUMENT_UPLOADED') {
        setActiveDesktopModule('projects');
        setMobileTab('projects');
        setMobileSubModule(null);
      } else if (notif.category === 'REMINDER') {
        setActiveDesktopModule('reminders');
        setMobileSubModule('reminders');
      }
    } catch (err) {
      console.error('Notification click handler error', err);
    }
  };

  const submitVerificationAction = async (path: string, payload?: object) => {
    const headers = getAuthHeaders();
    if (!payload) delete headers['Content-Type'];
    const response = await fetch('/api/verification/' + path, {
      method: 'POST',
      headers,
      body: payload ? JSON.stringify(payload) : undefined,
    });
    if (!response.ok) {
      const failure = await response.json().catch(() => null);
      throw new Error(failure?.error || 'Verification could not be updated.');
    }
    await fetchVerifications();
  };

  // Chat message sender
  const handleSendChatMessage = async (text: string, attachmentUrl?: string, attachmentName?: string) => {
    if (!selectedProjectCode) throw new Error('Select a project before sending a message.');
    const code = selectedProjectCode;
    const res = await fetch(`/api/chat/projects/${encodeURIComponent(code)}/messages`, {
      method: 'POST',
      headers: getAuthHeaders(),
      body: JSON.stringify({ messageText: text, attachmentKey: attachmentUrl }),
    });
    if (!res.ok) {
      const error = await res.json().catch(() => null);
      throw new Error(error?.error || `Unable to send message (${res.status}).`);
    }
    const message: ChatMessageItem = await res.json();
    setChatMessagesByProject((previous) => {
      const thread = previous[chatThreadKey] ?? [];
      if (thread.some((item) => item.id === message.id)) return previous;
      return { ...previous, [chatThreadKey]: [...thread, { ...message, attachmentName }] };
    });
  };

  const dismissToast = useCallback((id: string) => {
    setToastQueue((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const handleOpenVaultDeepLink = useCallback(
    (target: VaultDeepLinkTarget) => {
      if (!user) return;
      const access = validateVaultDeepLinkAccess(target, {
        userRole: user.role,
        projects,
        projectsLoaded,
      });
      if (!access.allowed) {
        if (access.reason === 'PENDING') {
          setPendingUrlDeepLink(target);
        } else {
          setDeepLinkToast({ type: 'error', message: access.message });
        }
        return;
      }

      const matchedProject = access.project;
      const targetPhaseUpper = (target.phase || '').toUpperCase();
      const targetFolderUpper = (target.folder || '').toUpperCase();

      setDeepLinkToast(null);
      setGlobalSearch('');
      setSelectedProjectCode(matchedProject.projectCode);

      // Desktop navigation
      setDesktopDeepLinkTarget(target);
      setIsCreateProjectOpen(false);
      setActiveDesktopModule('projects');

      // Mobile navigation
      setActiveDrawing(null);
      setMobileSubModule(null);
      setMobileTab('projects');

      if (targetPhaseUpper === 'SITE_PHOTOS' || targetFolderUpper === '17_SITE_PHOTOS') {
        setMobileDeepLinkSitePhotos(true);
        setMobileDeepLinkPhase(null);
        setMobileDeepLinkDocId(null);
        setMobileDeepLinkIsOpen(false);
        setMobileDeepLinkNonce((n) => n + 1);
        setMobileProjectStep('detail');
      } else if (target.folder) {
        const mappedPhase: 'concept' | 'construction' | 'other' =
          targetPhaseUpper === 'CONSTRUCTION'
            ? 'construction'
            : targetPhaseUpper === 'CONCEPT'
              ? 'concept'
              : 'other';
        setActivePhase(mappedPhase);
        setActivePhaseCode(targetPhaseUpper || mappedPhase.toUpperCase());
        setActiveFolderName(target.folder);
        setActiveFolderCategoryCode(target.folder);
        setMobileDeepLinkDocId(target.docId || null);
        setMobileDeepLinkIsOpen(true);
        setMobileDeepLinkSitePhotos(false);
        setMobileDeepLinkPhase(null);
        setMobileProjectStep('folder');
      } else if (target.docId) {
        // Resolve document's folder on Mobile when link only carries project + docId
        setMobileDeepLinkSitePhotos(false);
        setMobileDeepLinkPhase(null);
        setMobileDeepLinkDocId(null);
        setMobileDeepLinkIsOpen(false);
        setMobileDeepLinkNonce((n) => n + 1);
        setMobileProjectStep('detail');
        void (async () => {
          try {
            const res = await fetch(
              `/api/vault/projects/${encodeURIComponent(matchedProject.projectCode)}/documents`,
              { headers: getAuthHeaders() },
            );
            if (!res.ok) return;
            const data = await res.json();
            const foldersList: any[] = Array.isArray(data.folders) ? data.folders : [];
            const foundFolder = foldersList.find(
              (f) =>
                Array.isArray(f.documents) &&
                f.documents.some((d: any) => d.id === target.docId),
            );
            if (!foundFolder) {
              setDeepLinkToast({
                type: 'error',
                message: 'Requested drawing is no longer available.',
              });
              return;
            }
            const fPhaseUpper = String(foundFolder.phaseGroup || 'OTHER').toUpperCase();
            if (foundFolder.categoryCode === '17_SITE_PHOTOS') {
              if (user.role !== 'ADMIN') {
                setDeepLinkToast({
                  type: 'error',
                  message: 'You do not have access to this project or resource.',
                });
                return;
              }
              setMobileDeepLinkSitePhotos(true);
              setMobileProjectStep('detail');
              return;
            }
            setActivePhase(
              fPhaseUpper === 'CONSTRUCTION'
                ? 'construction'
                : fPhaseUpper === 'CONCEPT'
                  ? 'concept'
                  : 'other',
            );
            setActivePhaseCode(fPhaseUpper);
            setActiveFolderName(foundFolder.folderName || foundFolder.categoryCode);
            setActiveFolderCategoryCode(foundFolder.categoryCode || '');
            setMobileDeepLinkDocId(target.docId || null);
            setMobileDeepLinkIsOpen(true);
            setMobileProjectStep('folder');
          } catch {
            // Keep project detail visible on transient failure
          }
        })();
      } else if (target.phase) {
        setMobileDeepLinkSitePhotos(false);
        setMobileDeepLinkPhase(target.phase);
        setMobileDeepLinkDocId(null);
        setMobileDeepLinkIsOpen(false);
        setMobileDeepLinkNonce((n) => n + 1);
        setMobileProjectStep('detail');
      } else {
        setMobileDeepLinkSitePhotos(false);
        setMobileDeepLinkPhase(null);
        setMobileDeepLinkDocId(null);
        setMobileDeepLinkIsOpen(false);
        setMobileDeepLinkNonce((n) => n + 1);
        setMobileProjectStep('detail');
      }
    },
    [user, projectsLoaded, projects, getAuthHeaders],
  );

  useEffect(() => {
    if (!user || !projectsLoaded || !pendingUrlDeepLink) return;
    const toOpen = pendingUrlDeepLink;
    setPendingUrlDeepLink(null);
    try {
      window.sessionStorage.removeItem('af_pending_deep_link');
      if (window.location.search.includes('nav=vault')) {
        window.history.replaceState(null, '', window.location.pathname);
      }
    } catch {
      // Ignore history errors
    }
    handleOpenVaultDeepLink(toOpen);
  }, [user, projectsLoaded, pendingUrlDeepLink, handleOpenVaultDeepLink]);

  if (!user) {
    return <LoginPage />;
  }

  const selectedProject = projects.find((p) => p.projectCode === selectedProjectCode) || projects[0] || {
    id: '',
    projectCode: selectedProjectCode || '',
    name: '',
    category: '',
    siteLocation: '',
    status: 'ACTIVE',
    totalAgreedFee: 0,
    advancePaymentReceived: 0,
    allowClientDownloads: 'ALL_APPROVED',
    showPricingClientLeader: false,
    showPricingClientViewer: false,
    allowClientMeetings: true,
    documentCount: 0,
    folderCount: 16,
    completionPercentage: 0,
    populatedFolders: 0,
  };

  // Filtered collections based on global search
  const mobileSelectedProject = projects.find(
    (project) => project.projectCode === selectedProjectCode
  );
  const filteredProjects = globalSearch
    ? projects.filter((p) => p.name.toLowerCase().includes(globalSearch.toLowerCase()) || p.projectCode.toLowerCase().includes(globalSearch.toLowerCase()))
    : projects;

  // ---------------------------------------------------------------------------
  // DESKTOP CONTENT VIEW
  // ---------------------------------------------------------------------------
  const desktopContent = (
    <div style={{ minHeight: '100%', boxSizing: 'border-box' }}>
      {activeDesktopModule === 'dashboard' && (
        <DesktopDashboardView
          user={user}
          projects={projects}
          meetings={meetings}
          verifications={verifications}
          payments={payments}
          announcementsCount={announcementsCount}
          policiesCount={policiesCount}
          targets={targets}
          attendanceStatus={attendanceStatus}
          unreadChatsCount={unreadByModule.chats || unreadByModule.chat || 0}
          remindersCount={remindersCount}
          unreadNotificationsCount={unreadCount}
          unreadByModule={unreadByModule}
          onNavigateTab={(tab) => {
            if (tab === 'policies') {
              setActiveDesktopModule('policies');
              setDesktopAnnouncementsTab('policies');
            } else if (tab === 'announcements') {
              setActiveDesktopModule('announcements');
              setDesktopAnnouncementsTab('announcements');
            } else if (tab === 'updates') {
              setActiveDesktopModule('updates');
              setDesktopAttendanceMode('updates');
            } else if (tab === 'devices') {
              setActiveDesktopModule('settings');
              setDesktopSettingsTab('devices');
            } else {
              setActiveDesktopModule(tab);
            }
          }}
          onOpenNewProject={() => setIsCreateProjectOpen(true)}
          onOpenProfileSlidebar={() => setIsProfileSlidebarOpen(true)}
          onOpenUpload={() => setActiveDesktopModule('projects')}
          onScheduleMeeting={() => setActiveDesktopModule('meetings')}
          onPunchAttendance={() => {
            setActiveDesktopModule('attendance');
            setDesktopAttendanceMode('attendance');
          }}
        />
      )}

      {activeDesktopModule === 'projects' && isCreateProjectOpen && (
        <DesktopCreateProjectView
          onCancel={() => setIsCreateProjectOpen(false)}
          onProjectCreated={() => {
            setIsCreateProjectOpen(false);
            fetchProjects();
          }}
          authHeaders={getAuthHeaders()}
        />
      )}

      {activeDesktopModule === 'projects' && !isCreateProjectOpen && (
        <DesktopProjectsView
          userRole={user.role}
          projects={filteredProjects}
          selectedProjectCode={selectedProjectCode}
          allowClientDownloads={selectedProject?.allowClientDownloads}
          onSelectProject={(code) => setSelectedProjectCode(code)}
          onCreateProject={() => setIsCreateProjectOpen(true)}
          onRefreshProjects={fetchProjects}
          onNavigateProgress={() => setActiveDesktopModule('progress')}
          initialFolderTarget={desktopFolderTarget}
          onConsumeInitialFolderTarget={() => setDesktopFolderTarget(null)}
          initialDeepLinkTarget={desktopDeepLinkTarget}
          onConsumeInitialDeepLinkTarget={() => setDesktopDeepLinkTarget(null)}
          authHeaders={getAuthHeaders()}
        />
      )}

      {activeDesktopModule === 'progress' && (
        <UnifiedProgressReportView
          userRole={user.role}
          projects={projects}
          selectedProjectCode={selectedProjectCode}
          onSelectProject={(code) => setSelectedProjectCode(code)}
          onOpenVault={(projectCode, categoryCode) => {
            if (projectCode) setSelectedProjectCode(projectCode);
            if (projectCode && categoryCode) {
              setDesktopFolderTarget({ projectCode, categoryCode });
            }
            setActiveDesktopModule('projects');
          }}
          authHeaders={getAuthHeaders()}
        />
      )}

      {activeDesktopModule === 'meetings' && (
        <UnifiedMeetingsView
          userRole={user.role}
          userName={user.fullName}
          currentUserId={user.id}
          projectCode={selectedProjectCode}
          selectedProjectCode={selectedProjectCode}
          projects={projects}
          meetings={meetings}
          allowMeetings={user.allowMeetings}
          getAuthHeaders={getAuthHeaders}
          onRefresh={fetchMeetings}
          onArrangeMeeting={async (data) => {
            const res = await fetch('/api/meetings/request', {
              method: 'POST',
              headers: getAuthHeaders(),
              body: JSON.stringify(data),
            });
            if (!res.ok) {
              const err = await res.json().catch(() => ({}));
              throw new Error(err.error || 'Failed to schedule meeting.');
            }
            await fetchMeetings();
          }}
          onRequestMeeting={async (data) => {
            const res = await fetch('/api/meetings/request', {
              method: 'POST',
              headers: getAuthHeaders(),
              body: JSON.stringify(data),
            });
            if (!res.ok) {
              const err = await res.json().catch(() => ({}));
              throw new Error(err.error || 'Failed to request meeting.');
            }
            await fetchMeetings();
          }}
          onRescheduleMeeting={async (id, payload) => {
            const res = await fetch(`/api/meetings/${id}/reschedule`, {
              method: 'POST',
              headers: getAuthHeaders(),
              body: JSON.stringify(payload),
            });
            if (!res.ok) {
              const err = await res.json().catch(() => ({}));
              throw new Error(err.error || 'Failed to reschedule meeting.');
            }
            await fetchMeetings();
          }}
          onApproveMeeting={async (id) => {
            const res = await fetch(`/api/meetings/${id}/approve`, {
              method: 'POST',
              headers: getAuthHeaders(),
              body: JSON.stringify({}),
            });
            if (!res.ok) {
              const err = await res.json().catch(() => ({}));
              throw new Error(err.error || 'Failed to approve meeting.');
            }
            await fetchMeetings();
          }}
          onRejectMeeting={async (id, reason) => {
            const res = await fetch(`/api/meetings/${id}/reject`, {
              method: 'POST',
              headers: getAuthHeaders(),
              body: JSON.stringify({ reason }),
            });
            if (!res.ok) {
              const err = await res.json().catch(() => ({}));
              throw new Error(err.error || 'Failed to reject meeting.');
            }
            await fetchMeetings();
          }}
          onCancelMeeting={async (id) => {
            const res = await fetch(`/api/meetings/${id}/cancel`, {
              method: 'POST',
              headers: getAuthHeaders(),
              body: JSON.stringify({}),
            });
            if (!res.ok) {
              const err = await res.json().catch(() => ({}));
              throw new Error(err.error || 'Failed to cancel meeting.');
            }
            await fetchMeetings();
          }}
        />
      )}

      {activeDesktopModule === 'payments' && (
        <UnifiedPaymentsView
          userRole={user.role}
          showPricing={user.showPricing}
          projects={projects}
          selectedProjectCode={selectedProjectCode}
          onSelectProjectCode={setSelectedProjectCode}
          payments={payments}
          getAuthHeaders={getAuthHeaders}
          onRefresh={fetchPayments}
          onCreatePayment={async (payload) => {
            const res = await fetch('/api/payments', {
              method: 'POST',
              headers: getAuthHeaders(),
              body: JSON.stringify(payload),
            });
            if (!res.ok) {
              const err = await res.json().catch(() => ({}));
              throw new Error(err.error || 'Failed to record payment');
            }
            await fetchPayments();
          }}
          onEditPayment={async (id, payload) => {
            const res = await fetch(`/api/payments/${id}`, {
              method: 'PATCH',
              headers: getAuthHeaders(),
              body: JSON.stringify(payload),
            });
            if (!res.ok) {
              const err = await res.json().catch(() => ({}));
              throw new Error(err.error || 'Failed to update payment');
            }
            await fetchPayments();
          }}
          onSubmitDiscrepancy={async (id, note) => {
            const res = await fetch(`/api/payments/${id}/discrepancy`, {
              method: 'POST',
              headers: getAuthHeaders(),
              body: JSON.stringify({ discrepancyNote: note }),
            });
            if (!res.ok) {
              const err = await res.json().catch(() => ({}));
              throw new Error(err.error || 'Failed to submit payment discrepancy');
            }
            await fetchPayments();
          }}
        />
      )}

      {activeDesktopModule === 'verification' && (
        <UnifiedVerificationView
          userRole={user.role}
          projectCode={selectedProjectCode}
          projects={projects}
          items={verifications}
          getAuthHeaders={getAuthHeaders}
          onRefresh={fetchVerifications}
          onApprove={(id, _notes, starRating) =>
            submitVerificationAction(
              encodeURIComponent(id) + '/approve',
              starRating ? { starRating } : {}
            )
          }
          onRequestRevision={(id, notes) => submitVerificationAction(encodeURIComponent(id) + '/revision', { notes })}
          onSubmitVerification={(payload) => submitVerificationAction('submit', payload)}
        />
      )}

      {(activeDesktopModule === 'attendance' || activeDesktopModule === 'updates') && (
        <UnifiedAttendanceView
          userRole={user.role}
          userName={user.fullName}
          mode={activeDesktopModule === 'updates' ? 'updates' : 'attendance'}
          projects={projects}
          attendanceStatus={attendanceStatus}
          getAuthHeaders={getAuthHeaders}
          onClockInSuccess={fetchAttendance}
          onClockOutSuccess={fetchAttendance}
          onDailyUpdateSuccess={fetchAttendance}
        />
      )}

      {activeDesktopModule === 'targets' && (
        <UnifiedTargetsView
          userRole={user.role}
          projects={projects}
          targets={targets}
          getAuthHeaders={getAuthHeaders}
          onRefresh={fetchTargets}
        />
      )}

      {activeDesktopModule === 'announcements' && (
        <UnifiedAnnouncementsView
          userRole={user.role}
          projects={projects}
          authHeaders={getAuthHeaders()}
          initialSection="announcements"
          onOpenDeepLink={handleOpenVaultDeepLink}
        />
      )}

      {activeDesktopModule === 'policies' && (
        <UnifiedAnnouncementsView
          userRole={user.role}
          projects={projects}
          authHeaders={getAuthHeaders()}
          initialSection="policies"
          onOpenDeepLink={handleOpenVaultDeepLink}
        />
      )}

      {activeDesktopModule === 'chats' && (
        <UnifiedChatView
          user={user}
          projects={projects}
          activeProjectCode={selectedProjectCode}
          messages={chatMessages}
          loadError={chatLoadError}
          onSelectThread={(code) => setSelectedProjectCode(code)}
          onSendMessage={handleSendChatMessage}
          getAuthHeaders={getAuthHeaders}
          onOpenDeepLink={handleOpenVaultDeepLink}
        />
      )}

      {activeDesktopModule === 'reminders' && (
        <UnifiedRemindersView
          userRole={user.role}
          projects={projects}
          getAuthHeaders={getAuthHeaders}
          onRefreshCounts={fetchCounts}
        />
      )}

      {activeDesktopModule === 'portfolio' && (
        <PortfolioView
          userRole={user.role}
          authHeaders={getAuthHeaders()}
          onBack={() => setActiveDesktopModule('dashboard')}
          compact={false}
        />
      )}

      {activeDesktopModule === 'settings' && (
        <UnifiedSettingsView
          userRole={user.role}
          projects={projects}
          initialTab={desktopSettingsTab}
          getAuthHeaders={getAuthHeaders}
          onProjectsRefresh={fetchProjects}
        />
      )}

      {activeDesktopModule === 'profile' && (
        <div style={{ maxWidth: '720px', margin: '0 auto' }}>
          <MobileProfileView
            user={user}
            projects={projects}
            onChangePassword={user.role === 'ADMIN' ? () => setIsChangePasswordOpen(true) : undefined}
            onLogout={logout}
            onDeleteAccount={async () => {
              const res = await fetch('/api/auth/me', {
                method: 'DELETE',
                headers: getAuthHeaders(),
              });
              if (!res.ok) {
                const err = await res.json().catch(() => ({}));
                throw new Error(err.error || 'Failed to delete account.');
              }
              logout();
            }}
            onBack={() => setActiveDesktopModule('dashboard')}
          />
        </div>
      )}
    </div>
  );

  // ---------------------------------------------------------------------------
  // MOBILE CONTENT VIEW
  // ---------------------------------------------------------------------------
  const mobileContent = (
    <div>
      {/* Sub-module overlay from action grid or drawer */}
      {mobileSubModule ? (
        <div>
          {mobileSubModule === 'verification' && (
            <UnifiedVerificationView
              userRole={user.role}
              items={verifications}
              projects={projects}
              authHeaders={getAuthHeaders()}
              onApprove={(id, _notes, starRating) =>
            submitVerificationAction(
              encodeURIComponent(id) + '/approve',
              starRating ? { starRating } : {}
            )
          }
              onRequestRevision={(id, notes) => submitVerificationAction(encodeURIComponent(id) + '/revision', { notes })}
              onSubmitVerification={(payload) => submitVerificationAction('submit', payload)}
              onRefresh={fetchVerifications}
              onBack={() => setMobileSubModule(null)}
            />
          )}

          {mobileSubModule === 'payments' && (
            <UnifiedPaymentsView
              userRole={user.role}
              showPricing={user.showPricing}
              projects={projects}
              selectedProjectCode={selectedProjectCode}
              onSelectProjectCode={setSelectedProjectCode}
              payments={payments}
              authHeaders={getAuthHeaders()}
              onCreatePayment={async (p) => {
                const res = await fetch('/api/payments', {
                  method: 'POST',
                  headers: getAuthHeaders(),
                  body: JSON.stringify(p),
                });
                if (!res.ok) {
                  const err = await res.json().catch(() => ({}));
                  throw new Error(err.error || 'Failed to record payment');
                }
                await fetchPayments();
              }}
              onUpdatePayment={async (id, payload) => {
                const res = await fetch(`/api/payments/${id}`, {
                  method: 'PATCH',
                  headers: getAuthHeaders(),
                  body: JSON.stringify(payload),
                });
                if (!res.ok) {
                  const err = await res.json().catch(() => ({}));
                  throw new Error(err.error || 'Failed to update payment');
                }
                await fetchPayments();
              }}
              onSubmitDiscrepancy={async (id, note) => {
                const res = await fetch(`/api/payments/${id}/discrepancy`, {
                  method: 'POST',
                  headers: getAuthHeaders(),
                  body: JSON.stringify({ discrepancyNote: note }),
                });
                if (!res.ok) {
                  const err = await res.json().catch(() => ({}));
                  throw new Error(err.error || 'Failed to submit payment discrepancy');
                }
                await fetchPayments();
              }}
              onRefresh={fetchPayments}
              onBack={() => setMobileSubModule(null)}
            />
          )}

          {(mobileSubModule === 'attendance' || mobileSubModule === 'updates') && (
            <UnifiedAttendanceView
              userRole={user.role}
              userFullName={user.fullName}
              mode={mobileSubModule === 'updates' ? 'updates' : 'attendance'}
              projects={projects}
              attendanceStatus={attendanceStatus}
              getAuthHeaders={getAuthHeaders}
              authHeaders={getAuthHeaders()}
              onClockInSuccess={fetchAttendance}
              onClockOutSuccess={fetchAttendance}
              onDailyUpdateSuccess={fetchAttendance}
              onBack={() => setMobileSubModule(null)}
            />
          )}

          {mobileSubModule === 'chat' && (
            <UnifiedChatView
              userRole={user.role}
              userName={user.fullName}
              projectCode={selectedProjectCode}
              projectName={selectedProject.name}
              availableProjects={projects}
              messages={chatMessages}
              loadError={chatLoadError}
              authHeaders={getAuthHeaders()}
              onSelectProject={setSelectedProjectCode}
              onSendMessage={handleSendChatMessage}
              onOpenDeepLink={handleOpenVaultDeepLink}
              onBack={() => setMobileSubModule(null)}
            />
          )}

          {mobileSubModule === 'announcements' && (
            <UnifiedAnnouncementsView
              userRole={user.role}
              projects={projects}
              initialTab="announcements"
              authHeaders={getAuthHeaders()}
              onOpenDeepLink={handleOpenVaultDeepLink}
              onBack={() => setMobileSubModule(null)}
            />
          )}

          {mobileSubModule === 'policies' && (
            <UnifiedAnnouncementsView
              userRole={user.role}
              projects={projects}
              initialTab="policies"
              authHeaders={getAuthHeaders()}
              onOpenDeepLink={handleOpenVaultDeepLink}
              onBack={() => setMobileSubModule(null)}
            />
          )}

          {mobileSubModule === 'targets' && (
            <UnifiedTargetsView
              userRole={user.role}
              projects={projects}
              targets={targets}
              authHeaders={getAuthHeaders()}
              onRefresh={fetchTargets}
              onBack={() => setMobileSubModule(null)}
            />
          )}

          {mobileSubModule === 'reminders' && (
            <UnifiedRemindersView
              userRole={user.role}
              projects={projects}
              authHeaders={getAuthHeaders()}
              onRefreshCounts={fetchCounts}
              onBack={() => setMobileSubModule(null)}
            />
          )}

          {mobileSubModule === 'progress' && (
            <UnifiedProgressReportView
              userRole={user.role}
              projects={projects}
              selectedProjectCode={selectedProjectCode}
              onSelectProjectCode={setSelectedProjectCode}
              onOpenVault={(projectCode, categoryCode, phaseGroup, folderName) => {
                if (projectCode) setSelectedProjectCode(projectCode);
                if (phaseGroup) {
                  setActivePhase(
                    phaseGroup === 'CONSTRUCTION' ? 'construction' : phaseGroup === 'OTHER' ? 'other' : 'concept'
                  );
                }
                const targetFolder = folderName || categoryCode;
                if (targetFolder) {
                  setActiveFolderName(targetFolder);
                  setMobileProjectStep('folder');
                } else {
                  setMobileProjectStep('detail');
                }
                setMobileSubModule(null);
                setMobileTab('projects');
              }}
              authHeaders={getAuthHeaders()}
              onBack={() => setMobileSubModule(null)}
            />
          )}

          {mobileSubModule === 'users' && (
            <UnifiedSettingsView
              mode="users"
              initialTab="users"
              userRole={user.role}
              projects={projects}
              onBack={() => setMobileSubModule(null)}
              onAddUserClick={() => setIsOnboardingOpen(true)}
              onProjectsRefresh={fetchProjects}
              authHeaders={getAuthHeaders()}
            />
          )}

          {mobileSubModule === 'activity' && (
            <UnifiedSettingsView
              mode="audit"
              initialTab="audit"
              userRole={user.role}
              authHeaders={getAuthHeaders()}
              onBack={() => setMobileSubModule(null)}
            />
          )}

          {mobileSubModule === 'devices' && (
            <UnifiedDeviceApprovalsView
              userRole={user.role}
              authHeaders={getAuthHeaders()}
              onBack={() => setMobileSubModule(null)}
            />
          )}

          {mobileSubModule === 'portfolio' && (
            <PortfolioView
              userRole={user.role}
              authHeaders={getAuthHeaders()}
              onBack={() => setMobileSubModule(null)}
              compact={true}
            />
          )}

          {mobileSubModule === 'settings' && (
            <UnifiedSettingsView
              mode="settings"
              initialTab="studio"
              userRole={user.role}
              authHeaders={getAuthHeaders()}
              onBack={() => setMobileSubModule(null)}
            />
          )}

          {mobileSubModule === 'profile' && (
            <MobileProfileView
              user={user}
              projects={projects}
              onChangePassword={user.role === 'ADMIN' ? () => setIsChangePasswordOpen(true) : undefined}
              onLogout={logout}
              onDeleteAccount={async () => {
                const res = await fetch('/api/auth/me', {
                  method: 'DELETE',
                  headers: getAuthHeaders(),
                });
                if (!res.ok) {
                  const err = await res.json().catch(() => ({}));
                  throw new Error(err.error || 'Failed to delete account.');
                }
                logout();
              }}
              onBack={() => setMobileSubModule(null)}
            />
          )}

          {mobileSubModule === 'about' && (
            <MobileAboutAppView onBack={() => setMobileSubModule(null)} />
          )}

          {mobileSubModule === 'support' && (
            <MobileHelpSupportView onBack={() => setMobileSubModule(null)} />
          )}
        </div>
      ) : (
        <>
          {/* TAB 1: HOME */}
          {mobileTab === 'home' && (
            <MobileDashboard
              user={user}
              metrics={{
                projectsCount: projects.filter((p) => p.status === 'ACTIVE').length,
                meetingsCount: meetings.filter(
                  (m: any) => m.status !== 'CANCELLED' && m.status !== 'REJECTED'
                ).length,
                paymentsCount: payments.length,
                announcementsCount,
                verificationsCount: verifications.filter((v) => {
                  const st = v.status as string;
                  return (
                    st === 'PENDING' ||
                    st === 'PENDING_REVIEW' ||
                    st === 'REVISION_REQUIRED' ||
                    st === 'REVISION_REQUESTED'
                  );
                }).length,
                targetsCount: targets.length,
                remindersCount,
                unreadChatCount: unreadByModule.chat || unreadByModule.chats || 0,
              }}
              attendanceStatus={attendanceStatus}
              unreadByModule={unreadByModule}
              onOpenProfileSlidebar={() => setIsProfileSlidebarOpen(true)}
              onNavigate={(tabKey) => {
                if (tabKey === 'projects') {
                  setMobileTab('projects');
                  setMobileProjectStep('list');
                } else if (tabKey === 'meetings') {
                  setMobileTab('meetings');
                } else if (tabKey === 'attendance') {
                  setMobileTab('attendance');
                } else {
                  setMobileSubModule(tabKey);
                }
              }}
            />
          )}

          {/* TAB 2: PROJECTS */}
          {mobileTab === 'projects' && (
            <>
              {(mobileProjectStep === 'list' || !mobileSelectedProject) && (
                <MobileProjectsView
                  projects={filteredProjects}
                  userRole={user.role}
                  authHeaders={getAuthHeaders()}
                  onRefreshProjects={fetchProjects}
                  selectedProjectCode={selectedProjectCode}
                  onSelectProject={(proj) => setSelectedProjectCode(proj.projectCode)}
                  onOpenProjectDetail={(code) => {
                    setSelectedProjectCode(code);
                    setMobileProjectStep('detail');
                  }}
                  canCreateProject={user.role === 'ADMIN'}
                  onCreateProjectClick={() => setIsCreateProjectOpen(true)}
                  viewMode={mobileProjectViewMode}
                  onViewModeChange={setMobileProjectViewMode}
                />
              )}

              {mobileProjectStep === 'detail' && mobileSelectedProject && (
                <MobileProjectDetailView
                  project={mobileSelectedProject}
                  userRole={user.role}
                  authHeaders={getAuthHeaders()}
                  initialSelectedPhase={mobileDeepLinkPhase}
                  initialShowSitePhotos={mobileDeepLinkSitePhotos}
                  deepLinkNonce={mobileDeepLinkNonce}
                  onConsumeDeepLink={() => {
                    setMobileDeepLinkPhase(null);
                    setMobileDeepLinkSitePhotos(false);
                  }}
                  onBack={() => setMobileProjectStep('list')}
                  onOpenProgressReport={() => {
                    setSelectedProjectCode(mobileSelectedProject.projectCode);
                    setMobileTab('home');
                    setMobileSubModule('progress');
                  }}
                  onSelectCategory={(phase, folderName, categoryCode, phaseGroup) => {
                    setActivePhase(phase);
                    setActivePhaseCode(phaseGroup || phase.toUpperCase());
                    setActiveFolderName(folderName);
                    setActiveFolderCategoryCode(categoryCode || '');
                    setMobileDeepLinkIsOpen(false);
                    setMobileProjectStep('folder');
                  }}
                  viewMode={mobileProjectViewMode}
                  onViewModeChange={setMobileProjectViewMode}
                />
              )}

              {mobileProjectStep === 'folder' && mobileSelectedProject && (
                <MobileDrawingFolderView
                  projectName={mobileSelectedProject.name}
                  projectCode={mobileSelectedProject.projectCode}
                  phaseName={activePhase === 'concept' ? 'Concept Design' : activePhase === 'construction' ? 'Construction Drawings' : 'Other Reference'}
                  phaseCode={activePhaseCode}
                  folderName={activeFolderName}
                  folderCategoryCode={activeFolderCategoryCode || undefined}
                  initialDocId={mobileDeepLinkDocId}
                  isDeepLinkOpen={mobileDeepLinkIsOpen}
                  onConsumeInitialDocId={() => {
                    setMobileDeepLinkDocId(null);
                    setMobileDeepLinkIsOpen(false);
                  }}
                  onBack={() => setMobileProjectStep('detail')}
                  onNavigateProjects={() => setMobileProjectStep('list')}
                  onNavigateDetail={() => setMobileProjectStep('detail')}
                  onSelectDrawing={(drawing) => setActiveDrawing(drawing)}
                  userRole={user.role}
                  allowClientDownloads={mobileSelectedProject.allowClientDownloads}
                  authHeaders={getAuthHeaders()}
                  viewMode={mobileProjectViewMode}
                  onViewModeChange={setMobileProjectViewMode}
                />
              )}
            </>
          )}

          {/* TAB 3: MEETINGS */}
          {mobileTab === 'meetings' && (
            <UnifiedMeetingsView
              userRole={user.role}
              userFullName={user.fullName}
              currentUserId={user.id}
              allowMeetings={user.allowMeetings}
              projects={projects}
              meetings={meetings as any}
              selectedProjectCode={selectedProjectCode}
              getAuthHeaders={getAuthHeaders}
              authHeaders={getAuthHeaders()}
              onRefresh={fetchMeetings}
              onBack={() => setMobileTab('home')}
            />
          )}

          {/* TAB 4: ATTENDANCE (STAFF ONLY) */}
          {mobileTab === 'attendance' && (
            <UnifiedAttendanceView
              userRole={user.role}
              userFullName={user.fullName}
              mode="attendance"
              projects={projects}
              attendanceStatus={attendanceStatus}
              getAuthHeaders={getAuthHeaders}
              authHeaders={getAuthHeaders()}
              onClockInSuccess={fetchAttendance}
              onClockOutSuccess={fetchAttendance}
              onDailyUpdateSuccess={fetchAttendance}
              onBack={() => setMobileTab('home')}
            />
          )}

          {/* TAB 5: MORE MENU */}
          {mobileTab === 'more' && (
            <MobileMoreMenu
              user={user}
              userRole={user.role}
              projects={projects}
              authHeaders={getAuthHeaders()}
              onOpenUserManagement={() => setMobileSubModule('users')}
              onOpenProfile={() => setMobileSubModule('profile')}
              onChangePassword={user.role === 'ADMIN' ? () => setIsChangePasswordOpen(true) : undefined}
              onNavigateTab={(tabKey) => setMobileSubModule(tabKey)}
              onLogout={logout}
            />
          )}
        </>
      )}
    </div>
  );

  return (
    <div>
      <ResponsiveShell
        user={user}
        activeDesktopModule={activeDesktopModule}
        onSelectDesktopModule={(mod, subTab) => {
          setActiveDesktopModule(mod);
          if (mod === 'settings' && subTab) {
            setDesktopSettingsTab(subTab as GovernanceTab);
          }
        }}
        activeMobileTab={mobileTab}
        isMobileInsideModule={mobileSubModule !== null || mobileTab !== 'home'}
        onBackToMobileDashboard={() => {
          setMobileTab('home');
          setMobileSubModule(null);
        }}
        onSelectMobileTab={(tab) => {
          const subModules = new Set([
            'settings',
            'userManagement',
            'users',
            'devices',
            'portfolio',
            'activity',
            'about',
            'support',
            'profile',
          ]);
          if (subModules.has(tab)) {
            setMobileSubModule(tab === 'userManagement' ? 'users' : tab);
          } else {
            setMobileTab(tab);
            setMobileSubModule(null);
            if (tab === 'projects') setMobileProjectStep('list');
          }
        }}
        onLogout={logout}
        onChangePassword={user.role === 'ADMIN' ? () => setIsChangePasswordOpen(true) : undefined}
        onOpenProfile={() => {
          setMobileSubModule('profile');
        }}
        isProfileSlidebarOpen={isProfileSlidebarOpen}
        onOpenProfileSlidebar={() => setIsProfileSlidebarOpen(true)}
        onCloseProfileSlidebar={() => setIsProfileSlidebarOpen(false)}
        onDeleteAccount={async () => {
          const res = await fetch('/api/auth/me', {
            method: 'DELETE',
            headers: getAuthHeaders(),
          });
          if (!res.ok) {
            const err = await res.json().catch(() => ({}));
            throw new Error(err.error || 'Failed to delete account.');
          }
          logout();
        }}
        notifications={notifications}
        unreadCount={unreadCount}
        onMarkAllNotificationsRead={handleMarkAllNotificationsRead}
        onNotificationClick={handleNotificationClick}
        searchValue={globalSearch}
        onSearchChange={setGlobalSearch}
        onOpenNotifications={() => setIsNotificationsOpen(true)}
        onContactSupport={() => {
          window.location.href = 'mailto:support@afdesign.studio?subject=A%26F%20Design%20Studio%20Support';
        }}
        studioName="A&F Design"
        desktopContent={desktopContent}
        mobileContent={mobileContent}
      />

      {/* Global Modals & Sheets */}
      <MobileNotificationsSheet
        isOpen={isNotificationsOpen}
        isMobile={!isDesktop}
        onClose={() => setIsNotificationsOpen(false)}
        notifications={notifications}
        unreadCount={unreadCount}
        onMarkAllRead={handleMarkAllNotificationsRead}
        onNotificationClick={handleNotificationClick}
      />

      {user.role === 'ADMIN' && (
        <MobileChangePasswordModal
          isOpen={isChangePasswordOpen}
          onClose={() => setIsChangePasswordOpen(false)}
          userName={user.fullName}
          userRole={user.role}
          authHeaders={getAuthHeaders()}
        />
      )}

      {!isDesktop && (
        <MobileCreateProjectModal
          isOpen={isCreateProjectOpen}
          onClose={() => setIsCreateProjectOpen(false)}
          onProjectCreated={() => {
            setIsCreateProjectOpen(false);
            fetchProjects();
          }}
          authHeaders={getAuthHeaders()}
        />
      )}

      <MobileDrawingSheetModal
        drawing={activeDrawing}
        onClose={() => setActiveDrawing(null)}
        projectName={selectedProject.name}
        projectCode={selectedProject.projectCode}
        phaseCode={activePhaseCode}
        folderCode={activeFolderCategoryCode || activeFolderName}
        phaseName={
          activePhase === 'concept'
            ? 'Concept Design'
            : activePhase === 'construction'
              ? 'Construction Drawings'
              : 'Other Reference'
        }
        folderName={activeFolderName}
        userRole={user.role}
        allowClientDownloads={selectedProject.allowClientDownloads}
        authHeaders={getAuthHeaders()}
      />

      {deepLinkToast && (
        <div
          data-testid="deeplink-access-toast"
          style={{
            position: 'fixed',
            bottom: isDesktop ? '24px' : '88px',
            left: '50%',
            transform: 'translateX(-50%)',
            zIndex: 5000,
            maxWidth: '92vw',
            width: '440px',
          }}
        >
          <ToastBanner
            type={deepLinkToast.type}
            message={deepLinkToast.message}
            onDismiss={() => setDeepLinkToast(null)}
          />
        </div>
      )}

      <AdminUserManagementModal
        isOpen={isOnboardingOpen}
        onClose={() => {
          setIsOnboardingOpen(false);
          fetchProjects();
        }}
      />

      <NotificationToastContainer
        toasts={toastQueue}
        isMobile={!isDesktop}
        onDismiss={dismissToast}
        onSelect={handleNotificationClick}
      />
    </div>
  );
}

export function App() {
  useEffect(() => {
    initGlobalNetworkLoading();
  }, []);

  return (
    <AuthProvider>
      <GlobalLoadingOverlay />
      <PwaOfflineBanner />
      <PwaInstallPrompt />
      <MainApp />
    </AuthProvider>
  );
}

export default App;
