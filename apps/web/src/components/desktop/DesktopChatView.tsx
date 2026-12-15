import React, { useState, useEffect, useMemo, useRef, useCallback } from 'react';
import {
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
import { downloadAuthenticatedFile } from '../../utils/fileDownload';
import {
  ChatAttachmentPreviewModal,
  type ChatAttachmentPreviewTarget,
} from '../shared/ChatAttachmentPreviewModal';
import { AuthenticatedChatImage } from '../shared/AuthenticatedChatImage';
import { ToastBanner } from '../shared/ToastBanner';
import { uploadChatAttachmentOriginal, validateChatAttachmentFile } from '../../utils/chatAttachmentUpload';
import { formatTimeHHMM } from '../../utils/dateFormat';
import { RichLinkText } from '../shared/RichLinkText';
import type { VaultDeepLinkTarget } from '../../utils/deepLink';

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

export interface DesktopChatViewProps {
  user: { fullName: string; role: UserRole };
  projects?: ProjectSummary[];
  threads?: ProjectThread[];
  activeProjectCode?: string;
  messages?: ChatMessageItem[];
  loadError?: string;
  onSelectThread?: (projectCode: string) => void;
  onSendMessage?: (text: string, attachmentUrl?: string, attachmentName?: string) => Promise<void> | void;
  getAuthHeaders?: () => Record<string, string>;
  onOpenDeepLink?: (target: VaultDeepLinkTarget, rawUrl: string) => void;
}

const MAX_ATTACHMENT_BYTES = 10 * 1024 * 1024; // 10 MB

export const DesktopChatView: React.FC<DesktopChatViewProps> = ({
  user,
  projects = [],
  threads,
  activeProjectCode,
  messages,
  loadError,
  onSelectThread,
  onSendMessage,
  getAuthHeaders,
  onOpenDeepLink,
}) => {
  const isRestricted = user.role === 'STAFF' || isClientViewerLikeRole(user.role);

  const derivedThreads = useMemo<ChatThreadItem[]>(() => {
    if (threads && threads.length > 0) return threads;
    return projects.map((p) => ({
      projectCode: p.projectCode,
      projectName: p.name,
    }));
  }, [threads, projects]);

  const [selectedCode, setSelectedCode] = useState<string>(
    activeProjectCode || derivedThreads[0]?.projectCode || '',
  );
  const [threadSearch, setThreadSearch] = useState<string>('');
  const [localMessages, setLocalMessages] = useState<ChatMessageItem[]>([]);
  const [optimisticMessages, setOptimisticMessages] = useState<Array<ChatMessageItem & { projectCode?: string; isUploading?: boolean }>>([]);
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
    if (activeProjectCode) {
      setSelectedCode(activeProjectCode);
    } else if (!selectedCode && derivedThreads.length > 0) {
      setSelectedCode(derivedThreads[0].projectCode);
    }
  }, [activeProjectCode, derivedThreads, selectedCode]);

  const authHeaders = useCallback(
    () => (getAuthHeaders ? getAuthHeaders() : { 'Content-Type': 'application/json' }),
    [getAuthHeaders],
  );

  const fetchThreadMessages = useCallback(
    async (code: string) => {
      if (isRestricted || !code) return;
      setLoadingMessages(true);
      try {
        const res = await fetch(`/api/chat/projects/${encodeURIComponent(code)}/messages`, {
          headers: authHeaders(),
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
            text: m.messageText || m.text || m.message || '',
            attachmentUrl: m.attachmentKey || m.attachmentUrl,
            attachmentName: m.attachmentName,
            createdAt: m.createdAt || new Date().toISOString(),
          })),
        );
      } catch (err: any) {
        setBanner({ type: 'error', text: err?.message || 'Unable to fetch project messages.' });
      } finally {
        setLoadingMessages(false);
      }
    },
    [isRestricted, authHeaders],
  );

  useEffect(() => {
    if (!messages && selectedCode) {
      void fetchThreadMessages(selectedCode);
    }
  }, [messages, selectedCode, fetchThreadMessages]);

  const activeMessages = messages || localMessages;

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
      <div className="desk-restricted-card" data-testid="chat-restricted-card">
        <div className="desk-restricted-icon-box">
          <Lock size={28} />
        </div>
        <h2 className="desk-restricted-title">Access Restricted</h2>
        <p className="desk-restricted-desc">
          {user.role === 'STAFF'
            ? 'Direct project messaging is strictly scoped between Studio Admin and the Client Leader.'
            : `${formatUserRoleLabel(user.role)} accounts do not have permission to participate in Client Leader chat rooms.`}
        </p>
      </div>
    );
  }

  const handleSelect = (code: string) => {
    setSelectedCode(code);
    onSelectThread?.(code);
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
        senderName: user.fullName || 'You',
        senderRole: user.role,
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
          authHeaders(),
        );
        finalAttachmentKeyOrUrl = uploaded.attachmentKey;
        finalAttachmentName = uploaded.fileName;
      }

      if (onSendMessage) {
        if (finalAttachmentName) await onSendMessage(messageText, finalAttachmentKeyOrUrl, finalAttachmentName);
        else await onSendMessage(messageText, finalAttachmentKeyOrUrl);
      } else {
        const res = await fetch(`/api/chat/projects/${encodeURIComponent(selectedCode)}/messages`, {
          method: 'POST',
          headers: authHeaders(),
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

  return (
    <div>
      {loadError && <div className="desk-banner error" role="alert">{loadError}</div>}
      <ToastBanner message={banner?.text} type={banner?.type} onDismiss={dismissBanner} />

      {derivedThreads.length === 0 ? (
        <div className="desk-empty-card">
          <MessageSquare size={28} style={{ color: 'var(--desk-gold)', marginBottom: 8 }} />
          <div style={{ fontWeight: 700, fontSize: 16, marginBottom: 4 }}>
            No active project threads yet
          </div>
          <p style={{ margin: 0, fontSize: 13, color: 'var(--desk-text-secondary)' }}>
            Once a project is created and assigned, its dedicated chat room appears here.
          </p>
        </div>
      ) : (
        <div className="desktop-chat-container">
          {/* Threads Pane */}
          <div className="desktop-chat-threads-pane" data-testid="chat-threads-pane">
            <div className="desktop-chat-threads-header" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                <span style={{ fontSize: 16, fontWeight: 700, color: '#1D1D1F' }}>Messages</span>
                {derivedThreads.reduce((acc, t) => acc + (t.unreadCount || 0), 0) > 0 && (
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
                    {derivedThreads.reduce((acc, t) => acc + (t.unreadCount || 0), 0)} unread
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
            <div className="desktop-chat-threads-list">
              {filteredThreads.map((t) => {
                const isActive = t.projectCode === selectedCode;
                const displayTitle = t.projectName || t.projectCode;
                const initials = displayTitle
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
                    className={`desktop-chat-thread-card ${isActive ? 'active' : ''}`}
                    style={{
                      width: '100%',
                      border: 'none',
                      borderBottom: '1px solid #F0EDE8',
                      borderLeft: isActive ? '4px solid #BF935A' : '4px solid transparent',
                      background: isActive ? '#FAF6F0' : 'transparent',
                      display: 'flex',
                      alignItems: 'center',
                      gap: 12,
                      textAlign: 'left',
                    }}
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
                          <span className="desktop-unread-badge" style={{ flexShrink: 0 }}>{t.unreadCount}</span>
                        ) : null}
                      </div>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Conversation Pane */}
          <div className="desktop-chat-conversation-pane" data-testid="chat-conversation-pane">
            <div className="desktop-chat-header">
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
                  {(activeThreadObj?.projectName || selectedCode).slice(0, 2).toUpperCase()}
                </div>
                <div>
                  <div style={{ fontSize: 15, fontWeight: 700, color: '#1D1D1F' }}>
                    {activeThreadObj?.projectName || selectedCode}
                  </div>
                  <div style={{ fontSize: 12, color: '#686869', marginTop: 2 }}>
                    Project {selectedCode} • Studio &amp; Client Leader Thread
                  </div>
                </div>
              </div>
            </div>

            <div className="desktop-chat-messages-container" data-testid="chat-messages-container">
              {loadingMessages && activeMessages.length === 0 ? (
                <div className="desk-empty-card" style={{ border: 'none' }}>
                  Loading conversation...
                </div>
              ) : activeMessages.length === 0 && optimisticMessages.filter((m) => m.projectCode === selectedCode).length === 0 ? (
                <div className="desk-empty-card" style={{ border: 'none' }}>
                  <MessageSquare size={24} style={{ color: 'var(--desk-gold)', marginBottom: 6 }} />
                  <div style={{ fontWeight: 600 }}>No messages in {selectedCode} yet</div>
                  <div style={{ fontSize: 12, color: 'var(--desk-text-muted)', marginTop: 4 }}>
                    Start the discussion below or attach reference photos/drawings (up to 10 MB).
                  </div>
                </div>
              ) : (
                [...activeMessages, ...optimisticMessages.filter((m) => m.projectCode === selectedCode)].map((msg) => {
                  const isMine = msg.senderName === user.fullName && msg.senderRole === user.role;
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
                      className={`desktop-chat-message-row ${isMine ? 'mine' : 'theirs'}`}
                      style={{ flexDirection: 'column', alignItems: isMine ? 'flex-end' : 'flex-start', gap: 4 }}
                    >
                      <div className={`desktop-chat-bubble ${isMine ? 'mine' : 'theirs'}`} style={{ boxShadow: 'none', opacity: isUploadingMsg ? 0.85 : 1 }}>
                        {msg.attachmentUrl && (
                          <div style={{ marginBottom: displayText ? 8 : 0 }}>
                            {isImageAttachment ? (
                              <AuthenticatedChatImage
                                src={msg.attachmentUrl}
                                alt={msg.attachmentName || 'Image attachment'}
                                headers={authHeaders()}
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
                          <div style={{ whiteSpace: 'pre-wrap', fontSize: 13.5, lineHeight: 1.5 }}>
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
                <span style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                  <ImageIcon size={14} />
                  Attached: <strong>{pendingAttachment.name}</strong>
                </span>
                <button
                  type="button"
                  className="desk-btn-close"
                  onClick={() => {
                    revokeBlobUrl(pendingAttachment?.url);
                    setPendingAttachment(null);
                  }}
                >
                  <X size={14} />
                </button>
              </div>
            )}

            <form className="desktop-chat-input-bar" onSubmit={handleSend}>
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
                disabled={sending || (!draftText.trim() && !pendingAttachment)}
                style={{
                  background: '#BF935A',
                  color: '#FFFFFF',
                  border: 'none',
                  borderRadius: 10,
                  padding: '10px 18px',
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
                <span>{sending ? 'Sending...' : 'Send message'}</span>
              </button>
            </form>
          </div>
        </div>
      )}

      <ChatAttachmentPreviewModal
        attachment={previewAttachment}
        headers={getAuthHeaders?.()}
        onClose={() => setPreviewAttachment(null)}
      />
    </div>
  );
};
