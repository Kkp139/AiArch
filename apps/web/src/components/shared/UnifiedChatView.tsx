import React, { useState, useEffect, useMemo, useRef, useCallback } from 'react';
import {
  ArrowLeft,
  Camera,
  ChevronRight,
  FileText,
  Loader2,
  Lock,
  MessageSquare,
  Mic,
  MoreHorizontal,
  Paperclip,
  Pin,
  Search,
  Send,
  Square,
  Star,
  X,
} from 'lucide-react';
import { UserRole } from '../../context/AuthContext';
import { formatUserRoleLabel, isClientViewerLikeRole } from '../../utils/roleLabels';
import type { ProjectSummary } from '../../App';
import type { ChatMessageItem } from '../../pages/Chat/ProjectChatRoom';
import { AuthHeadersInput, resolveAuthHeaders } from '../mobile/mobileAuth';
import {
  ChatAttachmentPreviewModal,
  type ChatAttachmentPreviewTarget,
} from './ChatAttachmentPreviewModal';
import { AuthenticatedChatImage } from './AuthenticatedChatImage';
import { AuthenticatedChatAudio } from './AuthenticatedChatAudio';
import { ToastBanner } from './ToastBanner';
import { uploadChatAttachmentOriginal, validateChatAttachmentFile } from '../../utils/chatAttachmentUpload';
import { formatTimeHHMM, getTodayIstYmd, addDaysYmd, toIstYmd } from '../../utils/dateFormat';
import { RichLinkText } from './RichLinkText';
import type { VaultDeepLinkTarget } from '../../utils/deepLink';
import './unified.css';

export type { ChatMessageItem };

function isImageAttachmentTarget(url?: string, name?: string): boolean {
  if (!url) return false;
  if (url.startsWith('data:image')) return true;
  if (name && /\.(png|jpe?g|webp|gif)$/i.test(name)) return true;
  try {
    return /\.(png|jpe?g|webp|gif)(\?|$)/i.test(decodeURIComponent(url));
  } catch {
    return /\.(png|jpe?g|webp|gif)(\?|$)/i.test(url);
  }
}

function isAudioAttachmentTarget(url?: string, name?: string): boolean {
  if (!url) return false;
  if (url.startsWith('data:audio')) return true;
  if (name && /\.(webm|ogg|m4a|mp3|wav)$/i.test(name)) return true;
  try {
    return /\.(webm|ogg|m4a|mp3|wav)(\?|$)/i.test(decodeURIComponent(url));
  } catch {
    return /\.(webm|ogg|m4a|mp3|wav)(\?|$)/i.test(url);
  }
}

function formatDayDividerLabel(iso: string): string {
  const ymd = toIstYmd(iso);
  const today = getTodayIstYmd();
  if (!ymd) return 'Today';
  if (ymd === today) return 'Today';
  if (ymd === addDaysYmd(today, -1)) return 'Yesterday';
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(ymd);
  if (!m) return ymd;
  const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  return `${m[3]} ${months[Math.max(0, Math.min(11, Number(m[2]) - 1))]} ${m[1]}`;
}

export interface ProjectThread {
  id?: string;
  projectCode: string;
  projectName?: string;
  clientName?: string;
  projectStatus?: string;
  lastMessage?: string;
  lastMessageTime?: string;
  lastSenderRole?: string;
  unreadCount?: number;
  isPinned?: boolean;
  isFavourite?: boolean;
  updatedAt?: string;
}

export type ChatThreadItem = ProjectThread;

export interface UnifiedChatViewProps {
  user?: { fullName: string; role: UserRole };
  userRole?: UserRole;
  userName?: string;
  projects?: ProjectSummary[];
  availableProjects?: ProjectSummary[];
  threads?: ProjectThread[];
  activeProjectCode?: string;
  projectCode?: string;
  projectName?: string;
  messages?: ChatMessageItem[];
  loadError?: string;
  authHeaders?: Record<string, string>;
  getAuthHeaders?: AuthHeadersInput;
  onSelectThread?: (projectCode: string) => void;
  onSelectProject?: (projectCode: string) => void;
  onSendMessage?: (text: string, attachmentUrl?: string, attachmentName?: string) => Promise<void> | void;
  onOpenDeepLink?: (target: VaultDeepLinkTarget, rawUrl: string) => void;
  onBack?: () => void;
}

const isTestEnv = typeof process !== 'undefined' && process.env?.NODE_ENV === 'test';

export const UnifiedChatView: React.FC<UnifiedChatViewProps> = ({
  user,
  userRole,
  userName = '',
  projects,
  availableProjects,
  threads,
  activeProjectCode,
  projectCode,
  projectName,
  messages,
  loadError,
  authHeaders,
  getAuthHeaders,
  onSelectThread,
  onSelectProject,
  onSendMessage,
  onOpenDeepLink,
  onBack,
}) => {
  const effectiveRole: UserRole = user?.role ?? userRole ?? 'STAFF';
  const effectiveUserName = user?.fullName ?? userName ?? '';
  const isRestricted = effectiveRole === 'STAFF' || isClientViewerLikeRole(effectiveRole);
  const hasAuth = Boolean(authHeaders || getAuthHeaders);

  const effectiveProjects = useMemo(
    () => projects ?? availableProjects ?? [],
    [projects, availableProjects],
  );

  const [fetchedThreads, setFetchedThreads] = useState<ChatThreadItem[] | null>(null);
  const [threadPrefsOverride, setThreadPrefsOverride] = useState<
    Record<string, { isPinned?: boolean; isFavourite?: boolean; unreadCount?: number }>
  >({});

  const baseThreads = useMemo<ChatThreadItem[]>(() => {
    if (threads && threads.length > 0) return threads;
    if (fetchedThreads && fetchedThreads.length > 0) return fetchedThreads;
    return effectiveProjects.map((p) => ({
      id: p.id,
      projectCode: p.projectCode,
      projectName: p.name,
      projectStatus: (p as any).status || 'ACTIVE',
    }));
  }, [threads, fetchedThreads, effectiveProjects]);

  const derivedThreads = useMemo<ChatThreadItem[]>(() => {
    return baseThreads
      .map((t) => {
        const ov = threadPrefsOverride[t.projectCode];
        if (!ov) return t;
        return {
          ...t,
          ...(ov.isPinned !== undefined ? { isPinned: ov.isPinned } : {}),
          ...(ov.isFavourite !== undefined ? { isFavourite: ov.isFavourite } : {}),
          ...(ov.unreadCount !== undefined ? { unreadCount: ov.unreadCount } : {}),
        };
      })
      .sort((a, b) => {
        if (Boolean(a.isPinned) !== Boolean(b.isPinned)) return a.isPinned ? -1 : 1;
        return 0;
      });
  }, [baseThreads, threadPrefsOverride]);

  const initialProjectCode = activeProjectCode ?? projectCode ?? '';

  const [selectedCode, setSelectedCode] = useState<string>(
    initialProjectCode || derivedThreads[0]?.projectCode || '',
  );
  const [showThreadList, setShowThreadList] = useState<boolean>(derivedThreads.length > 0);
  const [threadSearch, setThreadSearch] = useState<string>('');
  const [threadTab, setThreadTab] = useState<'ALL' | 'UNREAD' | 'FAVOURITES'>('ALL');
  const [projectFilter, setProjectFilter] = useState<string>('ALL');
  const [roleFilter, setRoleFilter] = useState<string>('ALL');
  const [statusFilter, setStatusFilter] = useState<string>('ALL');
  const [actionsMenuOpen, setActionsMenuOpen] = useState<boolean>(false);

  const [localMessages, setLocalMessages] = useState<ChatMessageItem[]>([]);
  const [optimisticMessages, setOptimisticMessages] = useState<
    Array<ChatMessageItem & { projectCode?: string; isUploading?: boolean }>
  >([]);
  const [loadingMessages, setLoadingMessages] = useState<boolean>(false);
  const [draftText, setDraftText] = useState<string>('');
  const [pendingAttachment, setPendingAttachment] = useState<{
    url: string;
    name: string;
    file?: File;
  } | null>(null);
  const [sending, setSending] = useState<boolean>(false);
  const [recording, setRecording] = useState<boolean>(false);
  const [banner, setBanner] = useState<{ type: 'error' | 'info'; text: string } | null>(null);
  const dismissBanner = useCallback(() => setBanner(null), []);
  const [previewAttachment, setPreviewAttachment] = useState<ChatAttachmentPreviewTarget | null>(null);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const imageInputRef = useRef<HTMLInputElement | null>(null);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const audioChunksRef = useRef<Blob[]>([]);
  const endOfChatRef = useRef<HTMLDivElement | null>(null);

  const resolvedHeaders = useCallback(
    (includeJsonContentType = false) =>
      resolveAuthHeaders(authHeaders ?? getAuthHeaders, includeJsonContentType),
    [authHeaders, getAuthHeaders],
  );

  useEffect(() => {
    if (isRestricted || !hasAuth || isTestEnv || (threads && threads.length > 0)) return;
    let cancelled = false;
    fetch('/api/chat/threads', { headers: resolvedHeaders(false) })
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (!cancelled && data && Array.isArray(data.threads)) {
          setFetchedThreads(data.threads);
        }
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [isRestricted, hasAuth, threads, resolvedHeaders]);

  useEffect(() => {
    const propCode = activeProjectCode ?? projectCode ?? '';
    if (propCode) {
      setSelectedCode(propCode);
    } else if (derivedThreads.length > 0) {
      setSelectedCode((prev) =>
        prev && derivedThreads.some((t) => t.projectCode === prev)
          ? prev
          : derivedThreads[0].projectCode,
      );
    } else {
      setSelectedCode('');
    }
  }, [activeProjectCode, projectCode, derivedThreads]);

  useEffect(() => {
    if (!actionsMenuOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setActionsMenuOpen(false);
    };
    const onMouseDown = (e: MouseEvent) => {
      const target = e.target as HTMLElement | null;
      if (!target?.closest('[data-chat-menu-root="true"]')) {
        setActionsMenuOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    document.addEventListener('mousedown', onMouseDown);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      document.removeEventListener('mousedown', onMouseDown);
    };
  }, [actionsMenuOpen]);

  const fetchThreadMessages = useCallback(
    async (code: string) => {
      if (isRestricted || !code) return;
      setLoadingMessages(true);
      try {
        const res = await fetch(`/api/chat/projects/${encodeURIComponent(code)}/messages`, {
          headers: resolvedHeaders(false),
        });
        if (!res.ok) {
          const err = await res.json().catch(() => ({}));
          throw new Error(err.error || 'Failed to load messages');
        }
        const data = await res.json();
        const rows: any[] = Array.isArray(data) ? data : data.messages || [];
        setLocalMessages(
          rows.map((m) => ({
            id: String(m.id),
            senderName: m.senderName || m.sender?.fullName || 'Studio Member',
            senderRole: (m.senderRole || m.sender?.role || 'ADMIN') as UserRole,
            text: m.messageText ?? m.text ?? m.message ?? '',
            attachmentUrl: m.attachmentUrl ?? m.attachmentKey ?? undefined,
            attachmentName: m.attachmentName ?? (m.attachmentKey ? m.attachmentKey.split('/').pop() : undefined),
            createdAt: m.createdAt || new Date().toISOString(),
          })),
        );
      } catch (err: any) {
        setBanner({ type: 'error', text: err?.message || 'Unable to fetch project messages.' });
      } finally {
        setLoadingMessages(false);
      }
    },
    [isRestricted, resolvedHeaders],
  );

  useEffect(() => {
    if (!messages && selectedCode) {
      void fetchThreadMessages(selectedCode);
    }
  }, [messages, selectedCode, fetchThreadMessages]);

  const activeMessages = messages ?? localMessages;

  useEffect(() => {
    if (typeof endOfChatRef.current?.scrollIntoView === 'function') {
      endOfChatRef.current.scrollIntoView({ behavior: 'smooth' });
    }
  }, [activeMessages.length, selectedCode]);

  const filteredThreads = useMemo(() => {
    const q = threadSearch.trim().toLowerCase();
    return derivedThreads.filter((t) => {
      if (threadTab === 'UNREAD' && !(t.unreadCount && t.unreadCount > 0)) return false;
      if (threadTab === 'FAVOURITES' && !t.isFavourite) return false;
      if (projectFilter !== 'ALL' && t.projectCode !== projectFilter) return false;
      if (roleFilter !== 'ALL' && t.lastSenderRole !== roleFilter) return false;
      if (statusFilter !== 'ALL' && (t.projectStatus || 'ACTIVE') !== statusFilter) return false;
      if (q) {
        const hay = [t.projectCode, t.projectName || '', t.clientName || '', t.lastMessage || '']
          .join(' ')
          .toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [derivedThreads, threadTab, projectFilter, roleFilter, statusFilter, threadSearch]);

  const revokeBlobUrl = (url?: string) => {
    if (url && url.startsWith('blob:') && typeof URL !== 'undefined' && typeof URL.revokeObjectURL === 'function') {
      URL.revokeObjectURL(url);
    }
  };

  useEffect(() => {
    return () => {
      revokeBlobUrl(pendingAttachment?.url);
    };
  }, [pendingAttachment?.url]);

  useEffect(() => {
    return () => {
      if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
        mediaRecorderRef.current.stop();
      }
    };
  }, []);

  if (isRestricted) {
    return (
      <div className="unified-chat-root">
        {onBack && (
          <div className="figma-subpage-header unified-chat-mobile-header">
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
              <button type="button" className="fig-back-arrow" onClick={onBack} aria-label="Go Back">
                <ArrowLeft size={20} />
              </button>
              <h2 className="fig-sub-title">Chats</h2>
            </div>
          </div>
        )}
        <div className="desk-restricted-card" data-testid="chat-restricted-card">
          <div className="desk-restricted-icon-box">
            <Lock size={28} />
          </div>
          <h2 className="desk-restricted-title">Access Restricted</h2>
          <p className="desk-restricted-desc">
            {effectiveRole === 'STAFF'
              ? 'Direct project messaging is strictly scoped between Studio Admin and the Client Leader.'
              : `${formatUserRoleLabel(effectiveRole)} accounts do not have permission to participate in Client Leader chat rooms.`}
          </p>
        </div>
      </div>
    );
  }

  const updateThreadPref = async (
    code: string,
    patch: { isPinned?: boolean; isFavourite?: boolean; markRead?: boolean },
  ) => {
    if (!code) return;
    setThreadPrefsOverride((prev) => ({
      ...prev,
      [code]: {
        ...prev[code],
        ...(patch.isPinned !== undefined ? { isPinned: patch.isPinned } : {}),
        ...(patch.isFavourite !== undefined ? { isFavourite: patch.isFavourite } : {}),
        ...(patch.markRead ? { unreadCount: 0 } : {}),
      },
    }));
    if (!hasAuth) return;
    try {
      await fetch(`/api/chat/threads/${encodeURIComponent(code)}/preferences`, {
        method: 'PATCH',
        headers: resolvedHeaders(true),
        body: JSON.stringify(patch),
      });
    } catch {
      setBanner({ type: 'error', text: 'Could not save chat preference.' });
    }
  };

  const handleSelect = (code: string) => {
    setSelectedCode(code);
    setShowThreadList(false);
    setActionsMenuOpen(false);
    onSelectThread?.(code);
    onSelectProject?.(code);
    const target = derivedThreads.find((t) => t.projectCode === code);
    if (target?.unreadCount && target.unreadCount > 0) {
      void updateThreadPref(code, { markRead: true });
    }
  };

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const validationErr = validateChatAttachmentFile(file);
    if (validationErr) {
      setBanner({ type: 'error', text: validationErr });
      e.target.value = '';
      return;
    }

    revokeBlobUrl(pendingAttachment?.url);
    const previewUrl =
      typeof URL !== 'undefined' && typeof URL.createObjectURL === 'function'
        ? URL.createObjectURL(file)
        : '';
    setPendingAttachment({ url: previewUrl, name: file.name, file });
    setBanner(null);
    e.target.value = '';
  };

  const handleToggleVoiceRecording = async () => {
    if (recording && mediaRecorderRef.current) {
      mediaRecorderRef.current.stop();
      setRecording(false);
      return;
    }
    if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') {
      setBanner({ type: 'info', text: 'Voice note recording is not supported in this browser.' });
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const recorder = new MediaRecorder(stream);
      audioChunksRef.current = [];
      recorder.ondataavailable = (ev) => {
        if (ev.data.size > 0) audioChunksRef.current.push(ev.data);
      };
      recorder.onstop = () => {
        stream.getTracks().forEach((tr) => tr.stop());
        const blob = new Blob(audioChunksRef.current, { type: recorder.mimeType || 'audio/webm' });
        if (blob.size > 0) {
          const ext = (recorder.mimeType || '').includes('ogg') ? 'ogg' : 'webm';
          const file = new File([blob], `voice-note-${Date.now()}.${ext}`, { type: blob.type });
          const previewUrl = URL.createObjectURL(blob);
          setPendingAttachment({ url: previewUrl, name: file.name, file });
        }
      };
      mediaRecorderRef.current = recorder;
      recorder.start();
      setRecording(true);
    } catch {
      setBanner({ type: 'error', text: 'Microphone permission denied or unavailable.' });
    }
  };

  const handleSend = async (e?: React.FormEvent | React.MouseEvent) => {
    if (e && e.preventDefault) e.preventDefault();
    const cleanText = draftText.trim();
    if (!selectedCode || sending) return;
    if (!cleanText && !pendingAttachment) return;

    const currentAttachment = pendingAttachment;
    const messageText = cleanText || (currentAttachment ? `Shared attachment: ${currentAttachment.name}` : '');
    const tempId = `optimistic-${Date.now()}`;

    setSending(true);
    setBanner(null);
    setDraftText('');
    setPendingAttachment(null);
    setOptimisticMessages((prev) => [
      ...prev,
      {
        id: tempId,
        projectCode: selectedCode,
        senderName: effectiveUserName || 'You',
        senderRole: effectiveRole,
        text: messageText,
        attachmentUrl: currentAttachment?.url,
        attachmentName: currentAttachment?.name,
        createdAt: new Date().toISOString(),
        isUploading: Boolean(currentAttachment),
      },
    ]);

    let sentOk = false;
    try {
      let finalAttachmentKeyOrUrl = currentAttachment?.url;
      let finalAttachmentName = currentAttachment?.name;
      if (currentAttachment?.file) {
        const uploaded = await uploadChatAttachmentOriginal(
          selectedCode,
          currentAttachment.file,
          resolvedHeaders(false),
        );
        finalAttachmentKeyOrUrl = uploaded.attachmentKey;
        finalAttachmentName = uploaded.fileName;
      }

      if (onSendMessage) {
        if (finalAttachmentName) {
          await onSendMessage(messageText, finalAttachmentKeyOrUrl, finalAttachmentName);
        } else {
          await onSendMessage(messageText, finalAttachmentKeyOrUrl);
        }
      } else {
        const res = await fetch(`/api/chat/projects/${encodeURIComponent(selectedCode)}/messages`, {
          method: 'POST',
          headers: resolvedHeaders(true),
          body: JSON.stringify({ messageText, attachmentKey: finalAttachmentKeyOrUrl }),
        });
        if (!res.ok) {
          const err = await res.json().catch(() => ({}));
          throw new Error(err.error || 'Failed to send message');
        }
        await fetchThreadMessages(selectedCode);
      }
      sentOk = true;
    } catch (err: any) {
      setBanner({ type: 'error', text: err?.message || 'Message failed to send.' });
      setDraftText(cleanText);
      if (currentAttachment) setPendingAttachment(currentAttachment);
    } finally {
      if (sentOk && currentAttachment?.file) {
        revokeBlobUrl(currentAttachment.url);
      }
      setOptimisticMessages((prev) => prev.filter((m) => m.id !== tempId));
      setSending(false);
    }
  };

  const activeThreadObj = derivedThreads.find((t) => t.projectCode === selectedCode);
  const displayProjectTitle = activeThreadObj?.projectName || projectName || selectedCode || 'Project Chat';
  const hasActiveThread = Boolean(selectedCode) || derivedThreads.length > 0;
  const showingMobileThreadList = showThreadList && derivedThreads.length > 0;
  const allMessagesForView = [
    ...activeMessages,
    ...optimisticMessages.filter((m) => m.projectCode === selectedCode),
  ];

  let lastDivider = '';

  return (
    <div className="unified-chat-root">
      {/* Mobile-only Breadcrumb + Header matching Figma 10 · Chats */}
      <div className="unified-chat-mobile-header" style={{ padding: '10px 16px 6px' }}>
        <div className="fig-breadcrumb-row">
          <span className="fig-breadcrumb-dot" aria-hidden="true" />
          <span className="fig-breadcrumb-link" onClick={onBack}>Home</span>
          <ChevronRight size={13} />
          <span className="fig-breadcrumb-current">Chats</span>
        </div>

        <div className="fig-sub-head">
          <div className="fig-sub-head-left">
            <button
              type="button"
              className="fig-back-arrow"
              onClick={() => {
                if (!showThreadList && derivedThreads.length > 0) {
                  setShowThreadList(true);
                } else {
                  onBack?.();
                }
              }}
              aria-label="Go Back"
            >
              <ArrowLeft size={20} />
            </button>
            {showingMobileThreadList ? (
              <h2 className="fig-sub-title">Chats</h2>
            ) : (
              <div style={{ display: 'flex', alignItems: 'center', gap: 10, minWidth: 0 }}>
                <span
                  aria-hidden="true"
                  style={{
                    width: 34,
                    height: 34,
                    borderRadius: '50%',
                    background: '#F1EDE7',
                    color: '#503E26',
                    fontSize: 12,
                    fontWeight: 700,
                    display: 'inline-flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    flexShrink: 0,
                  }}
                >
                  {displayProjectTitle.slice(0, 2).toUpperCase()}
                </span>
                <div style={{ minWidth: 0 }}>
                  <div style={{ fontSize: 15, fontWeight: 700, color: '#1D1D1F', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                    {displayProjectTitle}
                  </div>
                  <div style={{ fontSize: 11, color: '#686869' }}>{selectedCode}</div>
                </div>
              </div>
            )}
          </div>

          {!showingMobileThreadList && hasActiveThread && (
            <div data-chat-menu-root="true" style={{ display: 'inline-flex', alignItems: 'center', gap: 6, flexShrink: 0, position: 'relative' }}>
              <button
                type="button"
                className="fig-outline-btn"
                style={{ padding: '6px 10px', fontSize: 12, background: activeThreadObj?.isPinned ? '#F7F1E9' : '#FFFFFF' }}
                onClick={() => void updateThreadPref(selectedCode, { isPinned: !activeThreadObj?.isPinned })}
              >
                {activeThreadObj?.isPinned ? 'Pinned' : 'Pin chat'}
              </button>
              <button
                type="button"
                className="fig-outline-btn"
                style={{ padding: '6px 8px' }}
                aria-label="Chat options"
                onClick={() => setActionsMenuOpen((p) => !p)}
              >
                <MoreHorizontal size={16} />
              </button>
              {actionsMenuOpen && (
                <div className="fig-ann-menu-pop" style={{ top: 38, right: 0 }} role="menu" data-chat-menu-root="true">
                  <button
                    type="button"
                    className="fig-ann-menu-item"
                    onClick={() => {
                      setActionsMenuOpen(false);
                      void updateThreadPref(selectedCode, { isFavourite: !activeThreadObj?.isFavourite });
                    }}
                  >
                    <Star size={14} /> {activeThreadObj?.isFavourite ? 'Remove Favourite' : 'Add to Favourites'}
                  </button>
                  <button
                    type="button"
                    className="fig-ann-menu-item"
                    onClick={() => {
                      setActionsMenuOpen(false);
                      void updateThreadPref(selectedCode, { markRead: true });
                    }}
                  >
                    <MessageSquare size={14} /> Mark as read
                  </button>
                </div>
              )}
            </div>
          )}
        </div>
      </div>

      {loadError && <div className="desk-banner error" role="alert">{loadError}</div>}
      <ToastBanner message={banner?.text} type={banner?.type} onDismiss={dismissBanner} />

      {!hasActiveThread ? (
        <div className="desk-empty-card" data-testid="chat-empty-state">
          <MessageSquare size={28} style={{ color: 'var(--desk-gold)', marginBottom: 8 }} />
          <div style={{ fontWeight: 700, fontSize: 16, marginBottom: 4 }}>
            No active project threads yet
          </div>
          <p style={{ margin: 0, fontSize: 13, color: 'var(--desk-text-secondary)' }}>
            Once a project is created and assigned, its dedicated chat room appears here.
          </p>
        </div>
      ) : (
        <div className="unified-chat-container">
          {/* Left Threads Pane */}
          {derivedThreads.length > 0 && (
            <div
              className={`unified-chat-threads-pane ${!showingMobileThreadList ? 'unified-chat-mobile-hidden' : ''}`}
              data-testid="chat-threads-pane"
            >
              <div className="unified-chat-threads-header">
                <div className="fig-search-pill">
                  <Search size={15} color="#8E8E93" aria-hidden="true" />
                  <input
                    type="text"
                    placeholder="Search name"
                    aria-label="Search conversations"
                    value={threadSearch}
                    onChange={(e) => setThreadSearch(e.target.value)}
                  />
                </div>

                {/* 3 Figma Underline Tabs: All | Unread | Favourites */}
                <div className="fig-underline-tabs">
                  {(
                    [
                      { id: 'ALL', label: 'All' },
                      { id: 'UNREAD', label: 'Unread' },
                      { id: 'FAVOURITES', label: 'Favourites' },
                    ] as const
                  ).map((item) => (
                    <button
                      key={item.id}
                      type="button"
                      aria-pressed={threadTab === item.id}
                      className={`fig-underline-tab ${threadTab === item.id ? 'active' : ''}`}
                      onClick={() => setThreadTab(item.id)}
                    >
                      {item.label}
                    </button>
                  ))}
                </div>

                {/* 3 Filter Dropdowns: All projects | All roles | All statuses */}
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, minmax(0, 1fr))', gap: 6 }}>
                  <select
                    aria-label="Filter chats by project"
                    className="fig-filter-select"
                    style={{ height: 34, minHeight: 34, padding: '0 6px', fontSize: 11.5 }}
                    value={projectFilter}
                    onChange={(e) => setProjectFilter(e.target.value)}
                  >
                    <option value="ALL">All projects</option>
                    {derivedThreads.map((t) => (
                      <option key={t.projectCode} value={t.projectCode}>
                        {t.projectName || t.projectCode}
                      </option>
                    ))}
                  </select>
                  <select
                    aria-label="Filter chats by role"
                    className="fig-filter-select"
                    style={{ height: 34, minHeight: 34, padding: '0 6px', fontSize: 11.5 }}
                    value={roleFilter}
                    onChange={(e) => setRoleFilter(e.target.value)}
                  >
                    <option value="ALL">All roles</option>
                    <option value="ADMIN">Admin</option>
                    <option value="CLIENT_LEADER">Client Leader</option>
                  </select>
                  <select
                    aria-label="Filter chats by status"
                    className="fig-filter-select"
                    style={{ height: 34, minHeight: 34, padding: '0 6px', fontSize: 11.5 }}
                    value={statusFilter}
                    onChange={(e) => setStatusFilter(e.target.value)}
                  >
                    <option value="ALL">All statuses</option>
                    <option value="ACTIVE">Active</option>
                    <option value="INACTIVE">Inactive</option>
                  </select>
                </div>
              </div>

              <div className="unified-chat-threads-list">
                {filteredThreads.length === 0 ? (
                  <div style={{ padding: 24, textAlign: 'center', fontSize: 12.5, color: '#686869' }}>
                    No conversations match this filter.
                  </div>
                ) : (
                  filteredThreads.map((t) => {
                    const isActive = t.projectCode === selectedCode;
                    const displayTitle = t.projectName || t.projectCode;
                    const initials =
                      displayTitle
                        .trim()
                        .split(/\s+/)
                        .slice(0, 2)
                        .map((p) => p[0]?.toUpperCase() || '')
                        .join('') || 'PR';
                    return (
                      <button
                        key={t.projectCode}
                        type="button"
                        data-testid={`chat-thread-${t.projectCode}`}
                        className={`unified-chat-thread-card ${isActive ? 'active' : ''}`}
                        onClick={() => handleSelect(t.projectCode)}
                        style={{ background: isActive ? '#F7F1E9' : undefined }}
                      >
                        <div
                          style={{
                            width: 40,
                            height: 40,
                            borderRadius: '50%',
                            background: isActive ? '#886840' : '#F1EDE7',
                            color: isActive ? '#FFFFFF' : '#503E26',
                            fontSize: 13,
                            fontWeight: 700,
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'center',
                            flexShrink: 0,
                          }}
                        >
                          {initials}
                        </div>
                        <div style={{ flex: 1, minWidth: 0 }}>
                          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 6 }}>
                            <span
                              style={{
                                fontWeight: 700,
                                fontSize: 13.5,
                                color: '#1D1D1F',
                                overflow: 'hidden',
                                textOverflow: 'ellipsis',
                                whiteSpace: 'nowrap',
                                display: 'inline-flex',
                                alignItems: 'center',
                                gap: 4,
                              }}
                            >
                              {displayTitle}
                              {t.isPinned && <Pin size={11} color="#886840" aria-label="Pinned" />}
                              {t.isFavourite && <Star size={11} color="#D97706" fill="#D97706" aria-label="Favourite" />}
                            </span>
                            {(t.lastMessageTime || t.updatedAt) && (
                              <span style={{ fontSize: 11, color: '#686869', flexShrink: 0 }}>
                                {(() => {
                                  const raw = t.lastMessageTime || t.updatedAt || '';
                                  return formatTimeHHMM(raw, raw);
                                })()}
                              </span>
                            )}
                          </div>
                          <div style={{ fontSize: 11.5, color: '#686869', marginTop: 1 }}>
                            {t.projectCode}{t.clientName ? ` · ${t.clientName}` : ''}
                          </div>
                          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 6, marginTop: 2 }}>
                            <span
                              style={{
                                fontSize: 12,
                                color: '#686869',
                                whiteSpace: 'nowrap',
                                overflow: 'hidden',
                                textOverflow: 'ellipsis',
                              }}
                            >
                              {t.lastMessage || 'Open conversation'}
                            </span>
                            {t.unreadCount ? (
                              <span
                                style={{
                                  flexShrink: 0,
                                  minWidth: 20,
                                  height: 20,
                                  padding: '0 6px',
                                  borderRadius: 6,
                                  background: '#886840',
                                  color: '#FFFFFF',
                                  fontSize: 11,
                                  fontWeight: 700,
                                  display: 'inline-flex',
                                  alignItems: 'center',
                                  justifyContent: 'center',
                                }}
                              >
                                {t.unreadCount}
                              </span>
                            ) : null}
                          </div>
                        </div>
                      </button>
                    );
                  })
                )}
              </div>
            </div>
          )}

          {/* Right Conversation Pane */}
          <div
            className={`unified-chat-conversation-pane ${showingMobileThreadList ? 'unified-chat-mobile-hidden' : ''}`}
            data-testid="chat-conversation-pane"
          >
            <div className="unified-chat-desktop-header">
              <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
                <div
                  style={{
                    width: 40,
                    height: 40,
                    borderRadius: '50%',
                    background: '#F1EDE7',
                    color: '#503E26',
                    fontSize: 13,
                    fontWeight: 700,
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    flexShrink: 0,
                  }}
                >
                  {(displayProjectTitle || selectedCode).slice(0, 2).toUpperCase()}
                </div>
                <div>
                  <div style={{ fontSize: 15, fontWeight: 700, color: '#1D1D1F' }}>
                    {displayProjectTitle}
                  </div>
                  <div style={{ fontSize: 12, color: '#686869', marginTop: 1 }}>
                    {selectedCode} · Client Leader Thread
                  </div>
                </div>
              </div>

              <div data-chat-menu-root="true" style={{ display: 'inline-flex', alignItems: 'center', gap: 8, position: 'relative' }}>
                <button
                  type="button"
                  className="fig-outline-btn"
                  style={{
                    background: activeThreadObj?.isPinned ? '#F7F1E9' : '#FFFFFF',
                    color: activeThreadObj?.isPinned ? '#503E26' : '#1D1D1F',
                  }}
                  onClick={() => void updateThreadPref(selectedCode, { isPinned: !activeThreadObj?.isPinned })}
                >
                  {activeThreadObj?.isPinned ? 'Pinned' : 'Pin chat'}
                </button>
                <button
                  type="button"
                  className="fig-outline-btn"
                  style={{ padding: '8px 10px' }}
                  aria-label="More chat actions"
                  onClick={() => setActionsMenuOpen((p) => !p)}
                >
                  <MoreHorizontal size={16} />
                </button>
                {actionsMenuOpen && (
                  <div className="fig-ann-menu-pop" style={{ top: 42, right: 0 }} role="menu" data-chat-menu-root="true">
                    <button
                      type="button"
                      className="fig-ann-menu-item"
                      onClick={() => {
                        setActionsMenuOpen(false);
                        void updateThreadPref(selectedCode, { isFavourite: !activeThreadObj?.isFavourite });
                      }}
                    >
                      <Star size={14} /> {activeThreadObj?.isFavourite ? 'Remove Favourite' : 'Add to Favourites'}
                    </button>
                    <button
                      type="button"
                      className="fig-ann-menu-item"
                      onClick={() => {
                        setActionsMenuOpen(false);
                        void updateThreadPref(selectedCode, { markRead: true });
                      }}
                    >
                      <MessageSquare size={14} /> Mark as read
                    </button>
                  </div>
                )}
              </div>
            </div>

            <div className="unified-chat-messages-container" data-testid="chat-messages-container">
              {loadingMessages && activeMessages.length === 0 ? (
                <div className="desk-empty-card" style={{ border: 'none' }}>
                  Loading conversation...
                </div>
              ) : allMessagesForView.length === 0 ? (
                <div className="desk-empty-card" style={{ border: 'none' }}>
                  <MessageSquare size={24} style={{ color: 'var(--desk-gold)', marginBottom: 6 }} />
                  <div style={{ fontWeight: 600 }}>No messages in {selectedCode} yet</div>
                  <div style={{ fontSize: 12, color: 'var(--desk-text-muted)', marginTop: 4 }}>
                    Start the discussion below or attach reference photos, PDFs, or voice notes.
                  </div>
                </div>
              ) : (
                allMessagesForView.map((msg) => {
                  const divider = formatDayDividerLabel(msg.createdAt);
                  const showDivider = divider !== lastDivider;
                  lastDivider = divider;

                  const isMine = effectiveUserName
                    ? msg.senderName === effectiveUserName && msg.senderRole === effectiveRole
                    : msg.senderRole === effectiveRole;
                  const msgTime = formatTimeHHMM(msg.createdAt, '');
                  const isUploadingMsg = Boolean((msg as any).isUploading);
                  const isAutoAttachmentText =
                    Boolean(msg.attachmentUrl) &&
                    Boolean(msg.text) &&
                    (msg.text.startsWith('Shared attachment:') ||
                      msg.text === 'Attachment' ||
                      (msg.attachmentName && msg.text.trim() === msg.attachmentName.trim()));
                  const displayText = isAutoAttachmentText ? '' : msg.text;
                  const isImageAttachment = isImageAttachmentTarget(msg.attachmentUrl, msg.attachmentName);
                  const isAudioAttachment = isAudioAttachmentTarget(msg.attachmentUrl, msg.attachmentName);

                  return (
                    <React.Fragment key={msg.id}>
                      {showDivider && (
                        <div style={{ display: 'flex', justifyContent: 'center', margin: '6px 0' }}>
                          <span
                            style={{
                              background: '#EFECE6',
                              color: '#503E26',
                              fontSize: 11,
                              fontWeight: 600,
                              padding: '4px 12px',
                              borderRadius: 999,
                            }}
                          >
                            {divider}
                          </span>
                        </div>
                      )}
                      <div className={`unified-chat-message-row ${isMine ? 'mine' : 'theirs'}`}>
                        <div
                          className="unified-chat-bubble"
                          style={{
                            opacity: isUploadingMsg ? 0.85 : 1,
                            background: isMine ? '#F7F1E9' : '#FFFFFF',
                            border: isMine ? '1px solid #EDE3D4' : '1px solid #EAEAEA',
                          }}
                        >
                          {msg.attachmentUrl && (
                            <div style={{ marginBottom: displayText ? 8 : 0 }}>
                              {isAudioAttachment ? (
                                <AuthenticatedChatAudio
                                  src={msg.attachmentUrl}
                                  headers={resolvedHeaders(false)}
                                />
                              ) : isImageAttachment ? (
                                <AuthenticatedChatImage
                                  src={msg.attachmentUrl}
                                  alt={msg.attachmentName || 'Image attachment'}
                                  headers={resolvedHeaders(false)}
                                  onClick={() =>
                                    setPreviewAttachment({
                                      url: msg.attachmentUrl!,
                                      name: msg.attachmentName,
                                    })
                                  }
                                  style={{
                                    maxWidth: 260,
                                    maxHeight: 200,
                                    borderRadius: 10,
                                    display: 'block',
                                    cursor: 'pointer',
                                    objectFit: 'cover',
                                  }}
                                />
                              ) : (
                                <button
                                  type="button"
                                  onClick={() =>
                                    setPreviewAttachment({
                                      url: msg.attachmentUrl!,
                                      name: msg.attachmentName || 'Document.pdf',
                                    })
                                  }
                                  style={{
                                    display: 'flex',
                                    alignItems: 'center',
                                    justifyContent: 'space-between',
                                    gap: 10,
                                    padding: '10px 12px',
                                    borderRadius: 10,
                                    background: '#FFFFFF',
                                    border: '1px solid #E5E7EB',
                                    color: '#1D1D1F',
                                    fontSize: 12.5,
                                    fontWeight: 600,
                                    cursor: 'pointer',
                                    width: '100%',
                                    textAlign: 'left',
                                  }}
                                >
                                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}>
                                    <FileText size={16} color="#B42318" />
                                    <span>{msg.attachmentName || 'PDF Document'}</span>
                                  </span>
                                  <span style={{ fontSize: 11, color: '#886840', fontWeight: 600 }}>Open</span>
                                </button>
                              )}
                            </div>
                          )}
                          {displayText && (
                            <div style={{ whiteSpace: 'pre-wrap', fontSize: 13.5, lineHeight: 1.5, wordBreak: 'break-word' }}>
                              <RichLinkText text={displayText} onOpenDeepLink={onOpenDeepLink} />
                            </div>
                          )}
                          <div style={{ fontSize: 10.5, color: '#686869', marginTop: 4, display: 'flex', alignItems: 'center', gap: 6 }}>
                            <span>{msgTime}</span>
                            {isUploadingMsg && (
                              <span data-testid="chat-uploading-indicator" style={{ color: '#886840', fontWeight: 700, display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                                <Loader2 size={10} className="animate-spin" /> Uploading...
                              </span>
                            )}
                          </div>
                        </div>
                      </div>
                    </React.Fragment>
                  );
                })
              )}
              <div ref={endOfChatRef} />
            </div>

            <div className="unified-chat-composer-wrap">
              {pendingAttachment && (
                <div
                  style={{
                    padding: '8px 16px',
                    borderTop: '1px solid var(--desk-border-subtle)',
                    background: '#FAF8F5',
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                    fontSize: 12,
                  }}
                >
                  <span style={{ display: 'flex', alignItems: 'center', gap: 6, minWidth: 0 }}>
                    {isAudioAttachmentTarget(pendingAttachment.url, pendingAttachment.name) ? (
                      <Mic size={14} color="#886840" />
                    ) : (
                      <Paperclip size={14} style={{ flexShrink: 0 }} />
                    )}
                    <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                      Attached: <strong>{pendingAttachment.name}</strong>
                    </span>
                  </span>
                  <button
                    type="button"
                    className="desk-btn-close"
                    aria-label="Remove attachment"
                    onClick={() => {
                      revokeBlobUrl(pendingAttachment?.url);
                      setPendingAttachment(null);
                    }}
                  >
                    <X size={14} />
                  </button>
                </div>
              )}

              <form className="unified-chat-input-bar" onSubmit={handleSend}>
                <input
                  ref={fileInputRef}
                  type="file"
                  accept=".pdf,image/png,image/jpeg,image/webp,image/gif"
                  style={{ display: 'none' }}
                  onChange={handleFileChange}
                />
                <input
                  ref={imageInputRef}
                  type="file"
                  accept="image/png,image/jpeg,image/webp,image/gif"
                  style={{ display: 'none' }}
                  onChange={handleFileChange}
                />

                <button
                  type="button"
                  disabled={sending}
                  onClick={() => fileInputRef.current?.click()}
                  title="Attach PDF or image (max 10 MB)"
                  aria-label="Attach PDF or file"
                  className="fig-ann-icon-btn"
                >
                  <Paperclip size={17} />
                </button>
                <button
                  type="button"
                  disabled={sending}
                  onClick={() => imageInputRef.current?.click()}
                  title="Attach photo"
                  aria-label="Attach photo"
                  className="fig-ann-icon-btn"
                >
                  <Camera size={17} />
                </button>

                <input
                  type="text"
                  data-testid="chat-input-textarea"
                  style={{
                    flex: 1,
                    minWidth: 0,
                    borderRadius: 999,
                    background: '#F2F1EE',
                    border: '1px solid #EAE6E1',
                    padding: '10px 16px',
                    fontSize: 13.5,
                    outline: 'none',
                  }}
                  placeholder={recording ? 'Recording voice note...' : 'Message...'}
                  disabled={recording}
                  value={draftText}
                  onChange={(e) => setDraftText(e.target.value)}
                />

                {recording ? (
                  <button
                    type="button"
                    data-testid="chat-voice-note-btn"
                    aria-label="Stop voice note"
                    onClick={() => void handleToggleVoiceRecording()}
                    className="fig-danger-outline-btn"
                    style={{ padding: '10px 14px', borderRadius: 10, flexShrink: 0 }}
                  >
                    <Square size={14} />
                    <span className="unified-chat-send-label">Stop</span>
                  </button>
                ) : draftText.trim() || pendingAttachment ? (
                  <button
                    type="submit"
                    className="fig-primary-btn"
                    data-testid="chat-send-btn"
                    aria-label="Send message"
                    disabled={sending}
                    style={{ padding: '10px 16px', borderRadius: 10 }}
                  >
                    <Send size={14} />
                    <span className="unified-chat-send-label">{sending ? 'Sending...' : 'Send'}</span>
                  </button>
                ) : (
                  <button
                    type="button"
                    data-testid="chat-voice-note-btn"
                    aria-label="Record voice note"
                    onClick={() => void handleToggleVoiceRecording()}
                    className="fig-outline-btn"
                    style={{ padding: '10px 14px', borderRadius: 10, flexShrink: 0 }}
                  >
                    <Mic size={15} />
                    <span className="unified-chat-send-label">Voice note</span>
                  </button>
                )}
              </form>
            </div>
          </div>
        </div>
      )}

      <ChatAttachmentPreviewModal
        attachment={previewAttachment}
        headers={resolvedHeaders(false)}
        onClose={() => setPreviewAttachment(null)}
      />
    </div>
  );
};
