import React, { useState, useEffect, useMemo, useRef, useCallback } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  Send,
  Paperclip,
  MessageSquare,
  Search,
  Lock,
  Image as ImageIcon,
  FileText,
  X,
  Loader2,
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
import { ToastBanner } from './ToastBanner';
import { uploadChatAttachmentOriginal, validateChatAttachmentFile } from '../../utils/chatAttachmentUpload';
import { formatTimeHHMM } from '../../utils/dateFormat';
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

export interface ProjectThread {
  id?: string;
  projectCode: string;
  projectName?: string;
  clientName?: string;
  lastMessage?: string;
  lastMessageTime?: string;
  unreadCount?: number;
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

  const effectiveProjects = useMemo(
    () => projects ?? availableProjects ?? [],
    [projects, availableProjects],
  );

  const derivedThreads = useMemo<ChatThreadItem[]>(() => {
    if (threads && threads.length > 0) return threads;
    return effectiveProjects.map((p) => ({
      id: p.id,
      projectCode: p.projectCode,
      projectName: p.name,
    }));
  }, [threads, effectiveProjects]);

  const initialProjectCode = activeProjectCode ?? projectCode ?? '';

  const [selectedCode, setSelectedCode] = useState<string>(
    initialProjectCode || derivedThreads[0]?.projectCode || '',
  );
  const [showThreadList, setShowThreadList] = useState<boolean>(derivedThreads.length > 0);
  const [threadSearch, setThreadSearch] = useState<string>('');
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
  const [banner, setBanner] = useState<{ type: 'error' | 'info'; text: string } | null>(null);
  const dismissBanner = useCallback(() => setBanner(null), []);
  const [previewAttachment, setPreviewAttachment] = useState<ChatAttachmentPreviewTarget | null>(null);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const endOfChatRef = useRef<HTMLDivElement | null>(null);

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

  const resolvedHeaders = useCallback(
    (includeJsonContentType = false) =>
      resolveAuthHeaders(authHeaders ?? getAuthHeaders, includeJsonContentType),
    [authHeaders, getAuthHeaders],
  );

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
            attachmentName: m.attachmentName ?? (m.attachmentKey ? 'Attachment' : undefined),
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
    if (!q) return derivedThreads;
    return derivedThreads.filter(
      (t) =>
        t.projectCode.toLowerCase().includes(q) ||
        (t.projectName || '').toLowerCase().includes(q),
    );
  }, [derivedThreads, threadSearch]);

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

  if (isRestricted) {
    return (
      <div className="unified-chat-root">
        {onBack && (
          <div className="figma-subpage-header unified-chat-mobile-header">
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
              <button type="button" className="figma-back-btn" onClick={onBack} aria-label="Go Back">
                <ChevronLeft size={24} />
              </button>
              <h2 style={{ fontSize: '20px', fontWeight: 800, margin: 0 }}>Project Chat</h2>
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

  const handleSelect = (code: string) => {
    setSelectedCode(code);
    setShowThreadList(false);
    onSelectThread?.(code);
    onSelectProject?.(code);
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
    } catch (err: any) {
      setBanner({ type: 'error', text: err?.message || 'Message failed to send.' });
      setDraftText(cleanText);
      if (currentAttachment) setPendingAttachment(currentAttachment);
    } finally {
      if (currentAttachment?.file) {
        revokeBlobUrl(currentAttachment.url);
      }
      setOptimisticMessages((prev) => prev.filter((m) => m.id !== tempId));
      setSending(false);
    }
  };

  const activeThreadObj = derivedThreads.find((t) => t.projectCode === selectedCode);
  const displayProjectTitle = activeThreadObj?.projectName || projectName || selectedCode || 'Project Chat';
  const hasActiveThread = Boolean(selectedCode) || derivedThreads.length > 0;
  const totalUnread = derivedThreads.reduce((acc, t) => acc + (t.unreadCount || 0), 0);
  const showingMobileThreadList = showThreadList && derivedThreads.length > 0;

  return (
    <div className="unified-chat-root">
      {/* Mobile Subpage Header (<1024px) */}
      <div className="figma-subpage-header unified-chat-mobile-header" style={{ paddingBottom: '12px', boxSizing: 'border-box' }}>
        {onBack && (
          <div className="figma-breadcrumbs">
            <span className="figma-breadcrumb-link" onClick={onBack}>
              Home
            </span>
            <span className="figma-breadcrumb-sep">&gt;</span>
            <span className="active">Chat</span>
          </div>
        )}

        <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
          {onBack && (
            <button
              type="button"
              className="figma-back-btn"
              onClick={() => {
                if (!showThreadList && derivedThreads.length > 0) {
                  setShowThreadList(true);
                } else {
                  onBack();
                }
              }}
              aria-label="Go Back"
            >
              <ChevronLeft size={24} />
            </button>
          )}
          <div style={{ flex: 1, minWidth: 0 }}>
            <h2
              style={{
                fontSize: '18px',
                fontWeight: 800,
                margin: 0,
                color: '#0C0C0D',
                overflow: 'hidden',
                textOverflow: 'ellipsis',
                whiteSpace: 'nowrap',
              }}
            >
              {showingMobileThreadList
                ? 'Project Chats'
                : hasActiveThread
                ? displayProjectTitle
                : 'Project Chat'}
            </h2>
            {showingMobileThreadList ? (
              <div style={{ fontSize: '11px', color: '#686869' }}>
                Select a project to open consultation chat
              </div>
            ) : (
              hasActiveThread && (
                <div style={{ fontSize: '11px', color: '#686869', wordBreak: 'break-word' }}>
                  {selectedCode} Consultation Chat
                </div>
              )
            )}
          </div>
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
          {/* Threads Pane */}
          {derivedThreads.length > 0 && (
            <div
              className={`unified-chat-threads-pane ${!showingMobileThreadList ? 'unified-chat-mobile-hidden' : ''}`}
              data-testid="chat-threads-pane"
            >
              <div className="unified-chat-threads-header">
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                  <span style={{ fontSize: 16, fontWeight: 700, color: '#1D1D1F' }}>Messages</span>
                  {totalUnread > 0 && (
                    <span
                      style={{
                        fontSize: 11.5,
                        fontWeight: 600,
                        color: '#686869',
                        background: '#F5F4F2',
                        padding: '3px 9px',
                        borderRadius: 999,
                      }}
                    >
                      {totalUnread} unread
                    </span>
                  )}
                </div>
                <div style={{ position: 'relative' }}>
                  <Search
                    size={14}
                    style={{
                      position: 'absolute',
                      left: 12,
                      top: '50%',
                      transform: 'translateY(-50%)',
                      color: 'var(--desk-text-muted)',
                    }}
                  />
                  <input
                    type="text"
                    className="desk-form-input"
                    style={{
                      paddingLeft: 34,
                      fontSize: 13,
                      borderRadius: 999,
                      background: '#F9F9FB',
                      border: '1px solid #EAE7E3',
                    }}
                    placeholder="Search conversations"
                    value={threadSearch}
                    onChange={(e) => setThreadSearch(e.target.value)}
                  />
                </div>
              </div>
              <div className="unified-chat-threads-list">
                {filteredThreads.map((t) => {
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
                    >
                      <div
                        style={{
                          width: 40,
                          height: 40,
                          borderRadius: '50%',
                          background: '#EFEAE2',
                          color: '#352618',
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
                            }}
                          >
                            {displayTitle}
                          </span>
                          {(t.lastMessageTime || t.updatedAt) && (
                            <span style={{ fontSize: 11, color: '#86868B', flexShrink: 0 }}>
                              {(() => {
                                const raw = t.lastMessageTime || t.updatedAt || '';
                                return formatTimeHHMM(raw, raw);
                              })()}
                            </span>
                          )}
                        </div>
                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 6, marginTop: 3 }}>
                          <span
                            style={{
                              fontSize: 12,
                              color: '#686869',
                              whiteSpace: 'nowrap',
                              overflow: 'hidden',
                              textOverflow: 'ellipsis',
                            }}
                          >
                            {t.lastMessage || `Project ${t.projectCode}`}
                          </span>
                          {t.unreadCount ? (
                            <span className="desktop-unread-badge" style={{ flexShrink: 0 }}>
                              {t.unreadCount}
                            </span>
                          ) : null}
                        </div>
                      </div>
                      <ChevronRight size={18} color="#86868B" className="unified-chat-thread-chevron" />
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {/* Conversation Pane */}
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
                    borderRadius: 10,
                    background: '#352618',
                    color: '#FFFFFF',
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
                  <div style={{ fontSize: 12, color: '#686869', marginTop: 2 }}>
                    Project {selectedCode} • Studio &amp; Client Leader Thread
                  </div>
                </div>
              </div>
            </div>

            <div className="unified-chat-messages-container" data-testid="chat-messages-container">
              {loadingMessages && activeMessages.length === 0 ? (
                <div className="desk-empty-card" style={{ border: 'none' }}>
                  Loading conversation...
                </div>
              ) : activeMessages.length === 0 &&
                optimisticMessages.filter((m) => m.projectCode === selectedCode).length === 0 ? (
                <div className="desk-empty-card" style={{ border: 'none' }}>
                  <MessageSquare size={24} style={{ color: 'var(--desk-gold)', marginBottom: 6 }} />
                  <div style={{ fontWeight: 600 }}>No messages in {selectedCode} yet</div>
                  <div style={{ fontSize: 12, color: 'var(--desk-text-muted)', marginTop: 4 }}>
                    Start the discussion below or attach reference photos/drawings (up to 10 MB).
                  </div>
                </div>
              ) : (
                [...activeMessages, ...optimisticMessages.filter((m) => m.projectCode === selectedCode)].map((msg) => {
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
                  return (
                    <div
                      key={msg.id}
                      className={`unified-chat-message-row ${isMine ? 'mine' : 'theirs'}`}
                    >
                      <div className="unified-chat-bubble" style={{ opacity: isUploadingMsg ? 0.85 : 1 }}>
                        {msg.attachmentUrl && (
                          <div style={{ marginBottom: displayText ? 8 : 0 }}>
                            {isImageAttachment ? (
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
                                <span style={{ fontSize: 11, color: '#686869', fontWeight: 500 }}>Open</span>
                              </button>
                            )}
                          </div>
                        )}
                        {displayText && (
                          <div style={{ whiteSpace: 'pre-wrap', fontSize: 13.5, lineHeight: 1.5, wordBreak: 'break-word' }}>
                            <RichLinkText text={displayText} onOpenDeepLink={onOpenDeepLink} />
                          </div>
                        )}
                      </div>
                      <div style={{ fontSize: 11, color: '#86868B', paddingInline: 4, display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                        <span>{isMine ? 'You' : msg.senderName} &nbsp;{msgTime}</span>
                        {isUploadingMsg && (
                          <span data-testid="chat-uploading-indicator" style={{ color: '#9E743F', fontWeight: 700, display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                            <Loader2 size={11} className="animate-spin" /> Uploading...
                          </span>
                        )}
                      </div>
                    </div>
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
                    <ImageIcon size={14} style={{ flexShrink: 0 }} />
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
                  accept="image/*,.pdf"
                  style={{ display: 'none' }}
                  onChange={handleFileChange}
                />
                <button
                  type="button"
                  disabled={sending}
                  onClick={() => fileInputRef.current?.click()}
                  title="Attach file or PDF (max 10 MB)"
                  aria-label="Attach image or PDF"
                  style={{
                    width: 38,
                    height: 38,
                    borderRadius: '50%',
                    border: '1px solid #EAE7E3',
                    background: '#FAF8F5',
                    color: '#9E743F',
                    display: 'inline-flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    cursor: 'pointer',
                    flexShrink: 0,
                  }}
                >
                  <Paperclip size={16} />
                </button>
                <button
                  type="button"
                  disabled={sending}
                  onClick={() => fileInputRef.current?.click()}
                  title="Attach image"
                  style={{
                    width: 38,
                    height: 38,
                    borderRadius: '50%',
                    border: '1px solid #EAE7E3',
                    background: '#FAF8F5',
                    color: '#9E743F',
                    display: 'inline-flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    cursor: 'pointer',
                    flexShrink: 0,
                  }}
                >
                  <ImageIcon size={16} />
                </button>
                <input
                  type="text"
                  className="desk-form-input"
                  data-testid="chat-input-textarea"
                  style={{
                    flex: 1,
                    minWidth: 0,
                    borderRadius: 999,
                    background: '#F5F4F2',
                    border: '1px solid #EAE7E3',
                    padding: '10px 16px',
                    fontSize: 13.5,
                  }}
                  placeholder="Type here..."
                  value={draftText}
                  onChange={(e) => setDraftText(e.target.value)}
                />
                <button
                  type="submit"
                  className="desk-btn"
                  data-testid="chat-send-btn"
                  aria-label="Send message"
                  disabled={sending || (!draftText.trim() && !pendingAttachment)}
                  style={{
                    background: '#BF935A',
                    color: '#FFFFFF',
                    border: 'none',
                    borderRadius: 10,
                    padding: '10px 16px',
                    fontSize: 13.5,
                    fontWeight: 600,
                    cursor: sending || (!draftText.trim() && !pendingAttachment) ? 'not-allowed' : 'pointer',
                    opacity: sending || (!draftText.trim() && !pendingAttachment) ? 0.6 : 1,
                    flexShrink: 0,
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: 6,
                  }}
                >
                  <Send size={14} />
                  <span className="unified-chat-send-label">{sending ? 'Sending...' : 'Send message'}</span>
                </button>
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
