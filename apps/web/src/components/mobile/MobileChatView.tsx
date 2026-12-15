import React, { useState, useRef, useEffect, useCallback } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  Search,
  Send,
  Paperclip,
  MessageSquare,
  ShieldX,
  Image as ImageIcon,
  X,
  Loader2,
} from 'lucide-react';
import { UserRole } from '../../context/AuthContext';
import { isClientViewerLikeRole } from '../../utils/roleLabels';
import { ProjectSummary } from '../../App';
import { ChatMessageItem } from '../../pages/Chat/ProjectChatRoom';
import { AuthHeadersInput, resolveAuthHeaders } from './mobileAuth';
import { formatTimeHHMM } from '../../utils/dateFormat';
import { downloadAuthenticatedFile } from '../../utils/fileDownload';
import {
  ChatAttachmentPreviewModal,
  type ChatAttachmentPreviewTarget,
} from '../shared/ChatAttachmentPreviewModal';
import { AuthenticatedChatImage } from '../shared/AuthenticatedChatImage';
import { uploadChatAttachmentOriginal, validateChatAttachmentFile } from '../../utils/chatAttachmentUpload';
import { RichLinkText } from '../shared/RichLinkText';
import type { VaultDeepLinkTarget } from '../../utils/deepLink';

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

export interface MobileChatViewProps {
  userRole: UserRole;
  userName?: string;
  projectCode: string;
  projectName?: string;
  availableProjects?: ProjectSummary[];
  messages?: ChatMessageItem[];
  authHeaders?: Record<string, string>;
  getAuthHeaders?: AuthHeadersInput;
  onSelectProject?: (projectCode: string) => void;
  onSendMessage?: (text: string, attachmentUrl?: string, attachmentName?: string) => Promise<void> | void;
  loadError?: string;
  onOpenDeepLink?: (target: VaultDeepLinkTarget, rawUrl: string) => void;
  onBack: () => void;
}

const MAX_ATTACHMENT_BYTES = 10 * 1024 * 1024; // 10MB

export const MobileChatView: React.FC<MobileChatViewProps> = ({
  userRole,
  userName = '',
  projectCode,
  projectName,
  availableProjects = [],
  messages: propMessages,
  authHeaders,
  getAuthHeaders,
  onSelectProject,
  onSendMessage,
  loadError,
  onOpenDeepLink,
  onBack,
}) => {
  const [activeProjectCode, setActiveProjectCode] = useState(
    projectCode || availableProjects[0]?.projectCode || ''
  );
  const [showThreadList, setShowThreadList] = useState(availableProjects.length > 0);
  const [projectSearch, setProjectSearch] = useState('');
  const [localMessages, setLocalMessages] = useState<ChatMessageItem[]>([]);
  const [optimisticMessages, setOptimisticMessages] = useState<Array<ChatMessageItem & { projectCode?: string; isUploading?: boolean }>>([]);
  const [loading, setLoading] = useState(false);
  const [sending, setSending] = useState(false);
  const [inputText, setInputText] = useState('');
  const [attachedFile, setAttachedFile] = useState<{ url: string; name: string; file?: File } | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [previewAttachment, setPreviewAttachment] = useState<ChatAttachmentPreviewTarget | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const messagesEndRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (projectCode) {
      setActiveProjectCode(projectCode);
    } else if (availableProjects.length > 0) {
      setActiveProjectCode((prev) =>
        prev && availableProjects.some((p) => p.projectCode === prev)
          ? prev
          : availableProjects[0].projectCode
      );
    } else {
      setActiveProjectCode('');
    }
  }, [projectCode, availableProjects]);

  const fetchMessages = useCallback(async () => {
    if (!activeProjectCode || (userRole !== 'ADMIN' && userRole !== 'CLIENT_LEADER')) return;
    setLoading(true);
    try {
      const headers = resolveAuthHeaders(authHeaders ?? getAuthHeaders);
      const res = await fetch(
        `/api/chat/projects/${encodeURIComponent(activeProjectCode)}/messages`,
        { headers }
      );
      if (res.ok) {
        const data = await res.json();
        const rows = Array.isArray(data) ? data : data.messages || [];
        setLocalMessages(
          rows.map((m: any) => ({
            id: m.id,
            senderName: m.senderName || m.sender?.fullName || 'Studio Member',
            senderRole: m.senderRole || m.sender?.role || 'ADMIN',
            text: m.text ?? m.messageText ?? '',
            attachmentUrl: m.attachmentUrl ?? m.attachmentKey ?? undefined,
            attachmentName: m.attachmentName ?? (m.attachmentKey ? 'Attachment' : undefined),
            createdAt: m.createdAt,
          }))
        );
      }
    } catch {
      // Handled gracefully
    } finally {
      setLoading(false);
    }
  }, [activeProjectCode, authHeaders, getAuthHeaders, userRole]);

  useEffect(() => {
    if (!propMessages) {
      fetchMessages();
    }
  }, [propMessages, fetchMessages]);

  const activeMessages = propMessages ?? localMessages;

  useEffect(() => {
    if (typeof messagesEndRef.current?.scrollIntoView === 'function') {
      messagesEndRef.current.scrollIntoView({ behavior: 'smooth' });
    }
  }, [activeMessages.length, activeProjectCode]);

  const revokeBlobUrl = (url?: string) => {
    if (url && url.startsWith('blob:') && typeof URL !== 'undefined' && typeof URL.revokeObjectURL === 'function') {
      URL.revokeObjectURL(url);
    }
  };

  useEffect(() => {
    return () => {
      revokeBlobUrl(attachedFile?.url);
    };
  }, [attachedFile?.url]);

  // Strict RBAC: Only ADMIN and CLIENT_LEADER have access to Project Chat
  if (userRole === 'STAFF' || isClientViewerLikeRole(userRole)) {
    return (
      <div style={{ flex: 1, paddingBottom: '120px' }}>
        <div className="figma-subpage-header">
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
            <button type="button" className="figma-back-btn" onClick={onBack} aria-label="Go Back">
              <ChevronLeft size={24} />
            </button>
            <h2 style={{ fontSize: '20px', fontWeight: 800, margin: 0 }}>Project Chat</h2>
          </div>
        </div>
        <div style={{ padding: '44px 20px', textAlign: 'center' }}>
          <ShieldX size={48} color="#D92D20" style={{ margin: '0 auto 14px' }} />
          <h3 style={{ fontSize: '18px', fontWeight: 700, margin: '0 0 8px' }}>
            Access Restricted
          </h3>
          <p style={{ fontSize: '13px', color: '#686869', margin: 0 }}>
            Direct project communication is restricted to Studio Administrators and Client Leaders.
          </p>
        </div>
      </div>
    );
  }

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const validationErr = validateChatAttachmentFile(file);
    if (validationErr) {
      setErrorMsg(validationErr);
      e.target.value = '';
      return;
    }

    revokeBlobUrl(attachedFile?.url);
    setErrorMsg(null);
    const previewUrl =
      typeof URL !== 'undefined' && typeof URL.createObjectURL === 'function'
        ? URL.createObjectURL(file)
        : '';
    setAttachedFile({
      url: previewUrl,
      name: file.name,
      file,
    });
    e.target.value = '';
  };

  const handleSend = async (e: React.FormEvent) => {
    e.preventDefault();
    if (sending || !activeProjectCode || (!inputText.trim() && !attachedFile)) return;

    const text = inputText.trim();
    const currentAttachment = attachedFile;
    const tempId = `optimistic-${Date.now()}`;

    setSending(true);
    setErrorMsg(null);
    setInputText('');
    setAttachedFile(null);
    setOptimisticMessages((prev) => [
      ...prev,
      {
        id: tempId,
        projectCode: activeProjectCode,
        senderName: userName || 'You',
        senderRole: userRole,
        text: text || currentAttachment?.name || 'Attachment',
        attachmentUrl: currentAttachment?.url,
        attachmentName: currentAttachment?.name,
        createdAt: new Date().toISOString(),
        isUploading: Boolean(currentAttachment),
      },
    ]);

    try {
      let finalAttUrl = currentAttachment?.url;
      let finalAttName = currentAttachment?.name;
      if (currentAttachment?.file) {
        const headers = resolveAuthHeaders(authHeaders ?? getAuthHeaders);
        const uploaded = await uploadChatAttachmentOriginal(
          activeProjectCode,
          currentAttachment.file,
          headers,
        );
        finalAttUrl = uploaded.attachmentKey;
        finalAttName = uploaded.fileName;
      }

      if (onSendMessage) {
        const msgBody = text || (finalAttName ? `Shared attachment: ${finalAttName}` : '');
        await onSendMessage(msgBody, finalAttUrl, finalAttName);
      } else if (activeProjectCode) {
        const headers = resolveAuthHeaders(authHeaders ?? getAuthHeaders, true);
        const res = await fetch(
          `/api/chat/projects/${encodeURIComponent(activeProjectCode)}/messages`,
          {
            method: 'POST',
            headers,
            body: JSON.stringify({
              messageText: text || finalAttName || 'Attachment',
              attachmentKey: finalAttUrl,
            }),
          }
        );
        if (!res.ok) {
          const err = await res.json().catch(() => ({}));
          throw new Error(err.error || 'Failed to dispatch message.');
        }
        await fetchMessages();
      }
    } catch (error) {
      setErrorMsg(error instanceof Error ? error.message : 'Network error sending message.');
      setInputText(text);
      if (currentAttachment) setAttachedFile(currentAttachment);
    } finally {
      if (currentAttachment?.file) {
        revokeBlobUrl(currentAttachment.url);
      }
      setOptimisticMessages((prev) => prev.filter((m) => m.id !== tempId));
      setSending(false);
    }
  };

  const activeProjectObj = availableProjects.find((p) => p.projectCode === activeProjectCode);
  const displayProjectTitle = activeProjectObj?.name || projectName || activeProjectCode || 'Project Chat';
  const hasActiveThread = Boolean(activeProjectCode) || availableProjects.length > 0;

  return (
    <div
      style={{
        flex: 1,
        display: 'flex',
        flexDirection: 'column',
        height: '100%',
        minWidth: 0,
        boxSizing: 'border-box',
      }}
    >
      {/* Chat Header */}
      <div className="figma-subpage-header" style={{ paddingBottom: '12px', boxSizing: 'border-box' }}>
        <div className="figma-breadcrumbs">
          <span className="figma-breadcrumb-link" onClick={onBack}>
            Home
          </span>
          <span className="figma-breadcrumb-sep">&gt;</span>
          <span className="active">Chat</span>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
          <button
            type="button"
            className="figma-back-btn"
            onClick={() => {
              if (!showThreadList && availableProjects.length > 0) {
                setShowThreadList(true);
              } else {
                onBack();
              }
            }}
            aria-label="Go Back"
          >
            <ChevronLeft size={24} />
          </button>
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
              {showThreadList && availableProjects.length > 0
                ? 'Project Chats'
                : hasActiveThread
                ? displayProjectTitle
                : 'Project Chat'}
            </h2>
            {showThreadList && availableProjects.length > 0 ? (
              <div style={{ fontSize: '11px', color: '#686869' }}>
                Select a project to open consultation chat
              </div>
            ) : (
              hasActiveThread && (
                <div style={{ fontSize: '11px', color: '#686869', wordBreak: 'break-word' }}>
                  {activeProjectCode} Consultation Chat
                </div>
              )
            )}
          </div>
        </div>
      </div>

      {showThreadList && availableProjects.length > 0 ? (
        <div style={{ padding: '12px 16px 100px', display: 'flex', flexDirection: 'column', gap: '10px', overflowY: 'auto' }}>
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: '8px',
              background: '#FFFFFF',
              border: '1px solid #E5E7EB',
              borderRadius: '12px',
              padding: '9px 12px',
            }}
          >
            <Search size={16} color="#86868B" />
            <input
              type="search"
              value={projectSearch}
              onChange={(e) => setProjectSearch(e.target.value)}
              placeholder="Search projects..."
              style={{
                border: 'none',
                outline: 'none',
                background: 'transparent',
                width: '100%',
                fontSize: '13px',
                color: '#0C0C0D',
              }}
            />
          </div>

          {availableProjects
            .filter((p) => {
              const q = projectSearch.trim().toLowerCase();
              if (!q) return true;
              return p.name.toLowerCase().includes(q) || p.projectCode.toLowerCase().includes(q);
            })
            .map((p) => (
              <button
                key={p.id}
                type="button"
                onClick={() => {
                  setActiveProjectCode(p.projectCode);
                  onSelectProject?.(p.projectCode);
                  setShowThreadList(false);
                }}
                style={{
                  width: '100%',
                  textAlign: 'left',
                  background: '#FFFFFF',
                  borderRadius: '14px',
                  padding: '13px 14px',
                  border: '1px solid rgba(0,0,0,0.06)',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: '10px',
                  cursor: 'pointer',
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: '12px', minWidth: 0 }}>
                  <div
                    style={{
                      width: '38px',
                      height: '38px',
                      borderRadius: '10px',
                      background: '#F4EFEA',
                      color: '#352618',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      flexShrink: 0,
                    }}
                  >
                    <MessageSquare size={18} />
                  </div>
                  <div style={{ minWidth: 0 }}>
                    <div
                      style={{
                        fontSize: '14px',
                        fontWeight: 700,
                        color: '#0C0C0D',
                        overflow: 'hidden',
                        textOverflow: 'ellipsis',
                        whiteSpace: 'nowrap',
                      }}
                    >
                      {p.name}
                    </div>
                    <div style={{ fontSize: '11.5px', color: '#686869' }}>{p.projectCode}</div>
                  </div>
                </div>
                <ChevronRight size={18} color="#86868B" style={{ flexShrink: 0 }} />
              </button>
            ))}
        </div>
      ) : !hasActiveThread ? (
        <div
          data-testid="mobile-chat-empty-state"
          style={{
            margin: '16px',
            padding: '40px 20px',
            borderRadius: '16px',
            background: '#FFFFFF',
            border: '1px solid #E8E8E9',
            textAlign: 'center',
            color: '#686869',
            boxSizing: 'border-box',
          }}
        >
          <MessageSquare size={36} color="#BF935A" style={{ margin: '0 auto 10px' }} />
          <div style={{ fontWeight: 700, fontSize: '16px', color: '#0C0C0D', marginBottom: '6px' }}>
            No active project threads yet
          </div>
          <p style={{ margin: 0, fontSize: '13px', lineHeight: 1.5, wordBreak: 'break-word' }}>
            Once a project is created and assigned, its dedicated chat room appears here.
          </p>
        </div>
      ) : (
        <>
          {(errorMsg || loadError) && (
            <div
              style={{
                margin: '10px 16px 0 16px',
                padding: '8px 12px',
                borderRadius: '10px',
                background: '#FEF3F2',
                color: '#B42318',
                fontSize: '12px',
                fontWeight: 600,
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center',
                gap: '8px',
                wordBreak: 'break-word',
              }}
            >
              <span role="alert">{errorMsg || loadError}</span>
              <button
                type="button"
                onClick={() => setErrorMsg(null)}
                aria-label="Dismiss error"
                style={{ background: 'none', border: 'none', color: 'inherit', cursor: 'pointer', flexShrink: 0 }}
              >
                <X size={14} />
              </button>
            </div>
          )}

          {/* Messages Feed */}
          <div
            style={{
              flex: 1,
              overflowY: 'auto',
              padding: '14px 16px 150px 16px',
              display: 'flex',
              flexDirection: 'column',
              gap: '10px',
              minWidth: 0,
              boxSizing: 'border-box',
            }}
          >
            {loading && activeMessages.length === 0 ? (
              <div style={{ textAlign: 'center', padding: '50px 20px', color: '#686869' }}>
                <Loader2 size={26} color="#352618" className="animate-spin" style={{ margin: '0 auto 8px' }} />
                <div style={{ fontSize: '13px' }}>Loading channel messages...</div>
              </div>
            ) : activeMessages.length === 0 && optimisticMessages.filter((m) => m.projectCode === activeProjectCode).length === 0 ? (
              <div style={{ textAlign: 'center', padding: '50px 20px', color: '#686869' }}>
                <MessageSquare size={36} color="#BF935A" style={{ margin: '0 auto 10px' }} />
                <h4 style={{ margin: '0 0 6px', fontSize: '15px', fontWeight: 700, color: '#0C0C0D' }}>
                  No messages yet
                </h4>
                <p style={{ margin: 0, fontSize: '12px', wordBreak: 'break-word' }}>
                  Start the conversation for {displayProjectTitle}.
                </p>
              </div>
            ) : (
              [...activeMessages, ...optimisticMessages.filter((m) => m.projectCode === activeProjectCode)].map((msg) => {
                const isUploadingMsg = Boolean((msg as any).isUploading);
                const isMine = userName
                  ? msg.senderName === userName && msg.senderRole === userRole
                  : msg.senderRole === userRole;
                const formattedTime = msg.createdAt
                  ? formatTimeHHMM(msg.createdAt, msg.createdAt)
                  : msg.createdAt;

                return (
                  <div
                    key={msg.id}
                    style={{
                      alignSelf: isMine ? 'flex-end' : 'flex-start',
                      maxWidth: '82%',
                      background: isMine ? '#352618' : '#FFFFFF',
                      color: isMine ? '#FFFFFF' : '#0C0C0D',
                      borderRadius: isMine ? '16px 16px 4px 16px' : '16px 16px 16px 4px',
                      padding: '10px 14px',
                      boxShadow: '0 2px 6px rgba(0,0,0,0.05)',
                      border: isMine ? 'none' : '1px solid rgba(0,0,0,0.05)',
                      boxSizing: 'border-box',
                      minWidth: 0,
                    }}
                  >
                    <div
                      style={{
                        fontSize: '11px',
                        fontWeight: 700,
                        color: isMine ? '#E5C396' : '#BF935A',
                        marginBottom: '4px',
                        wordBreak: 'break-word',
                      }}
                    >
                      {msg.senderName}
                    </div>

                    {msg.attachmentUrl && (
                      <div style={{ marginBottom: '6px' }}>
                        {isImageAttachmentTarget(msg.attachmentUrl, msg.attachmentName) ? (
                          <AuthenticatedChatImage
                            src={msg.attachmentUrl}
                            alt={msg.attachmentName || 'Image attachment'}
                            headers={resolveAuthHeaders(authHeaders ?? getAuthHeaders)}
                            onClick={() =>
                              setPreviewAttachment({
                                url: msg.attachmentUrl!,
                                name: msg.attachmentName,
                              })
                            }
                            style={{
                              maxWidth: '100%',
                              maxHeight: '200px',
                              borderRadius: '10px',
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
                                name: msg.attachmentName || 'PDF Document',
                              })
                            }
                            style={{
                              display: 'flex',
                              alignItems: 'center',
                              justifyContent: 'space-between',
                              gap: '10px',
                              width: '100%',
                              background: isMine ? 'rgba(255,255,255,0.12)' : '#F9F4EF',
                              border: isMine ? '1px solid rgba(255,255,255,0.2)' : '1px solid #E5DFD5',
                              borderRadius: '10px',
                              padding: '9px 11px',
                              fontSize: '12px',
                              fontWeight: 600,
                              color: isMine ? '#FFFFFF' : '#352618',
                              wordBreak: 'break-word',
                              cursor: 'pointer',
                              textAlign: 'left',
                            }}
                          >
                            <span>{msg.attachmentName || 'PDF Document'}</span>
                            <span style={{ fontSize: '11px', opacity: 0.85, flexShrink: 0 }}>Open</span>
                          </button>
                        )}
                      </div>
                    )}

                    {msg.text &&
                      !(
                        msg.attachmentUrl &&
                        (msg.text.startsWith('Shared attachment:') ||
                          msg.text === 'Attachment' ||
                          (msg.attachmentName && msg.text.trim() === msg.attachmentName.trim()))
                      ) && (
                        <div style={{ fontSize: '13px', lineHeight: 1.45, wordBreak: 'break-word', whiteSpace: 'pre-wrap' }}>
                          <RichLinkText
                            text={msg.text}
                            onOpenDeepLink={onOpenDeepLink}
                            variant={isMine ? 'on-dark' : 'default'}
                          />
                        </div>
                      )}

                    <div
                      style={{
                        fontSize: '10px',
                        marginTop: '4px',
                        textAlign: 'right',
                        opacity: 0.75,
                        display: 'flex',
                        justifyContent: 'flex-end',
                        alignItems: 'center',
                        gap: '6px',
                      }}
                    >
                      {isUploadingMsg && (
                        <span data-testid="mobile-chat-uploading-indicator" style={{ display: 'inline-flex', alignItems: 'center', gap: '3px', fontWeight: 700 }}>
                          <Loader2 size={10} className="animate-spin" /> Uploading...
                        </span>
                      )}
                      <span>{formattedTime}</span>
                    </div>
                  </div>
                );
              })
            )}
            <div ref={messagesEndRef} />
          </div>

          {/* Bottom Sticky Message Composer (above dock) */}
          <div
            style={{
              position: 'fixed',
              bottom: '74px',
              left: '50%',
              transform: 'translateX(-50%)',
              width: '100%',
              maxWidth: '420px',
              background: '#FFFFFF',
              borderTop: '1px solid #E5E7EB',
              padding: '10px 14px',
              boxSizing: 'border-box',
              zIndex: 50,
            }}
          >
            {attachedFile && (
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  background: '#F4EFEA',
                  padding: '6px 10px',
                  borderRadius: '8px',
                  fontSize: '11px',
                  fontWeight: 600,
                  color: '#352618',
                  marginBottom: '8px',
                }}
              >
                <span style={{ display: 'flex', alignItems: 'center', gap: '6px', overflow: 'hidden', minWidth: 0 }}>
                  <ImageIcon size={13} style={{ flexShrink: 0 }} />
                  <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                    {attachedFile.name}
                  </span>
                </span>
                <button
                  type="button"
                  onClick={() => setAttachedFile(null)}
                  aria-label="Remove attachment"
                  style={{ background: 'none', border: 'none', cursor: 'pointer', color: '#352618', flexShrink: 0 }}
                >
                  <X size={13} />
                </button>
              </div>
            )}

            <form onSubmit={handleSend} style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
              <input
                type="file"
                ref={fileInputRef}
                onChange={handleFileChange}
                accept="image/*,.pdf"
                style={{ display: 'none' }}
              />
              <button
                type="button"
                disabled={sending}
                onClick={() => fileInputRef.current?.click()}
                aria-label="Attach image or PDF"
                style={{
                  width: '38px',
                  height: '38px',
                  borderRadius: '10px',
                  border: '1px solid #E5E7EB',
                  background: '#F9F9FB',
                  color: '#352618',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  cursor: 'pointer',
                  flexShrink: 0,
                }}
              >
                <Paperclip size={18} />
              </button>

              <input
                type="text"
                placeholder="Write a message..."
                value={inputText}
                onChange={(e) => setInputText(e.target.value)}
                style={{
                  flex: 1,
                  minWidth: 0,
                  height: '38px',
                  padding: '0 12px',
                  borderRadius: '10px',
                  border: '1px solid #E5E7EB',
                  fontSize: '13px',
                  boxSizing: 'border-box',
                }}
              />

              <button
                type="submit"
                aria-label="Send message"
                disabled={sending || (!inputText.trim() && !attachedFile)}
                style={{
                  width: '40px',
                  height: '38px',
                  borderRadius: '10px',
                  border: 'none',
                  background: '#352618',
                  color: '#FFFFFF',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  cursor: 'pointer',
                  flexShrink: 0,
                  opacity: sending || (!inputText.trim() && !attachedFile) ? 0.55 : 1,
                }}
              >
                <Send size={16} />
              </button>
            </form>
          </div>
        </>
      )}

      <ChatAttachmentPreviewModal
        attachment={previewAttachment}
        headers={resolveAuthHeaders(authHeaders ?? getAuthHeaders)}
        onClose={() => setPreviewAttachment(null)}
      />
    </div>
  );
};
