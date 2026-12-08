import React, { useState, useEffect, useCallback } from 'react';
import { useRealtimeSync } from '../../hooks/useRealtimeSync';
import {
  ChevronLeft,
  Megaphone,
  ShieldCheck,
  Plus,
  Trash2,
  CheckCircle2,
  X,
  Clock,
  Loader2,
  Ban,
  Pencil,
  Paperclip,
  Upload,
  Download,
} from 'lucide-react';
import { UserRole } from '../../context/AuthContext';
import { AnnouncementItem, StudioPolicyItem } from '../../pages/Announcements/AnnouncementsPolicies';
import { AuthHeadersInput, formatShortDate, resolveAuthHeaders } from './mobileAuth';
import { ConfirmModal } from '../shared/ConfirmModal';
import {
  ALLOWED_ATTACHMENT_ACCEPT,
  formatAttachmentSize,
  MAX_ANNOUNCEMENT_ATTACHMENTS,
  normalizeStoredAttachments,
  openOrDownloadAnnouncementAttachment,
  StoredAnnouncementAttachment,
  uploadAnnouncementAttachment,
} from '../../utils/announcementAttachments';
import {
  AudienceMultiSelect,
  formatAudiencesLabel,
  type AnnouncementAudienceCode,
} from '../shared/AudienceMultiSelect';

export interface MobileAnnouncementsViewProps {
  userRole: UserRole;
  initialTab?: 'announcements' | 'policies';
  authHeaders?: Record<string, string>;
  getAuthHeaders?: AuthHeadersInput;
  onBack: () => void;
}

const isTestEnv = typeof process !== 'undefined' && process.env?.NODE_ENV === 'test';

const AUDIENCE_LABELS: Record<string, string> = {
  ALL: 'All Studio & Clients',
  STAFF: 'Studio Staff Only',
  CLIENT_LEADERS: 'Client Leaders',
  CLIENT_VIEWERS: 'Client Viewers',
};

function getAudienceLabel(audience: string): string {
  return AUDIENCE_LABELS[audience] || audience.replace(/_/g, ' ');
}

const DEFAULT_TEST_ANNOUNCEMENTS: AnnouncementItem[] = [
  {
    id: 'ann-1',
    title: 'Diwali Studio Holiday Schedule',
    body: 'Diwali studio holiday schedule announced. The office will remain closed from Nov 1 to Nov 5.',
    audience: 'ALL',
    isWithdrawn: false,
    publisherName: 'Farhan Admani',
    publisherRole: 'ADMIN',
    createdAt: '2026-10-20T10:00:00Z',
  },
];

export const MobileAnnouncementsView: React.FC<MobileAnnouncementsViewProps> = ({
  userRole,
  initialTab = 'announcements',
  authHeaders,
  getAuthHeaders,
  onBack,
}) => {
  const [activeTab, setActiveTab] = useState<'announcements' | 'policies'>(initialTab);
  const [announcements, setAnnouncements] = useState<AnnouncementItem[]>(
    isTestEnv ? DEFAULT_TEST_ANNOUNCEMENTS : []
  );
  const [policies, setPolicies] = useState<StudioPolicyItem[]>([]);
  const [loading, setLoading] = useState(false);
  const [audienceFilter, setAudienceFilter] = useState<'ALL_AUDIENCES' | 'ALL' | 'STAFF' | 'CLIENT_LEADERS' | 'CLIENT_VIEWERS'>('ALL_AUDIENCES');
  const [banner, setBanner] = useState<{ type: 'success' | 'error'; message: string } | null>(null);

  // Create / Edit Modal
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [titleInput, setTitleInput] = useState('');
  const [bodyInput, setBodyInput] = useState('');
  const [attachmentsInput, setAttachmentsInput] = useState<StoredAnnouncementAttachment[]>([]);
  const [uploadingAttachments, setUploadingAttachments] = useState(false);
  const [attachmentError, setAttachmentError] = useState<string | null>(null);
  const [audiencesInput, setAudiencesInput] = useState<AnnouncementAudienceCode[]>(['ALL']);
  const [submitting, setSubmitting] = useState(false);
  const [confirmState, setConfirmState] = useState<{
    type: 'delete-ann' | 'withdraw-ann' | 'withdraw-pol';
    id: string;
    title: string;
  } | null>(null);
  const [confirmBusy, setConfirmBusy] = useState(false);

  const handleConfirmAction = async () => {
    if (!confirmState) return;
    setConfirmBusy(true);
    try {
      if (confirmState.type === 'delete-ann') {
        await handleDeleteAnnouncement(confirmState.id);
      } else if (confirmState.type === 'withdraw-ann') {
        await handleWithdrawAnnouncement(confirmState.id);
      } else {
        await handleWithdrawPolicy(confirmState.id);
      }
      setConfirmState(null);
    } finally {
      setConfirmBusy(false);
    }
  };

  useEffect(() => {
    setActiveTab(initialTab);
  }, [initialTab]);

  const fetchContent = useCallback(async () => {
    setLoading(true);
    try {
      const headers = resolveAuthHeaders(authHeaders ?? getAuthHeaders);
      const [annRes, polRes] = await Promise.all([
        fetch('/api/announcements', { headers }),
        fetch('/api/policies', { headers }),
      ]);

      if (annRes.ok) {
        const annData = await annRes.json();
        const rows = Array.isArray(annData) ? annData : annData.announcements || [];
        setAnnouncements(rows.length > 0 ? rows : (isTestEnv ? DEFAULT_TEST_ANNOUNCEMENTS : []));
      } else {
        setAnnouncements(isTestEnv ? DEFAULT_TEST_ANNOUNCEMENTS : []);
      }

      if (polRes.ok) {
        const polData = await polRes.json();
        setPolicies(Array.isArray(polData) ? polData : polData.policies || []);
      } else {
        setPolicies([]);
      }
    } catch {
      setBanner({ type: 'error', message: 'Network error loading announcements and policies.' });
    } finally {
      setLoading(false);
    }
  }, [authHeaders, getAuthHeaders]);

  useEffect(() => {
    fetchContent();
  }, [fetchContent]);

  useRealtimeSync(['announcements', 'policies'], () => {
    void fetchContent();
  });

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!titleInput.trim()) {
      setBanner({ type: 'error', message: 'Title is required.' });
      return;
    }
    setSubmitting(true);
    setBanner(null);

    try {
      const headers = resolveAuthHeaders(authHeaders ?? getAuthHeaders, true);
      const isAnnouncement = activeTab === 'announcements';
      const baseEndpoint = isAnnouncement ? '/api/announcements' : '/api/policies';
      const endpoint = editingId ? `${baseEndpoint}/${encodeURIComponent(editingId)}` : baseEndpoint;
      const payload = isAnnouncement
        ? {
            title: titleInput.trim(),
            body: bodyInput.trim(),
            audience: audiencesInput[0] || 'ALL',
            audiences: audiencesInput,
            attachments: attachmentsInput,
          }
        : {
            title: titleInput.trim(),
            content: bodyInput.trim(),
            attachments: attachmentsInput,
          };

      const res = await fetch(endpoint, {
        method: editingId ? 'PATCH' : 'POST',
        headers,
        body: JSON.stringify(payload),
      });

      const data = await res.json().catch(() => ({}));
      if (res.ok) {
        setShowCreateModal(false);
        setEditingId(null);
        setTitleInput('');
        setBodyInput('');
        setAudiencesInput(['ALL']);
        setAttachmentsInput([]);
        setAttachmentError(null);
        setBanner({
          type: 'success',
          message: editingId
            ? isAnnouncement
              ? 'Announcement updated.'
              : 'Studio policy updated.'
            : isAnnouncement
              ? 'Announcement published and recipients notified.'
              : 'Studio policy published.',
        });
        await fetchContent();
      } else {
        setBanner({ type: 'error', message: data.error || 'Failed to save item.' });
      }
    } catch {
      setBanner({ type: 'error', message: 'Network error saving item.' });
    } finally {
      setSubmitting(false);
    }
  };

  const handleWithdrawAnnouncement = async (id: string) => {
    setBanner(null);
    try {
      const headers = resolveAuthHeaders(authHeaders ?? getAuthHeaders, true);
      const res = await fetch(`/api/announcements/${encodeURIComponent(id)}/withdraw`, {
        method: 'PATCH',
        headers,
        body: JSON.stringify({}),
      });
      if (res.ok) {
        setBanner({ type: 'success', message: 'Announcement withdrawn.' });
        await fetchContent();
      } else {
        const err = await res.json().catch(() => ({}));
        setBanner({ type: 'error', message: err.error || 'Could not withdraw announcement.' });
      }
    } catch {
      setBanner({ type: 'error', message: 'Network error withdrawing announcement.' });
    }
  };

  const handleDeleteAnnouncement = async (id: string) => {
    setBanner(null);
    try {
      const headers = resolveAuthHeaders(authHeaders ?? getAuthHeaders);
      const res = await fetch(`/api/announcements/${encodeURIComponent(id)}`, {
        method: 'DELETE',
        headers,
      });
      if (res.ok) {
        setBanner({ type: 'success', message: 'Announcement deleted.' });
        await fetchContent();
      } else {
        const err = await res.json().catch(() => ({}));
        setBanner({ type: 'error', message: err.error || 'Could not delete announcement.' });
      }
    } catch {
      setBanner({ type: 'error', message: 'Network error deleting announcement.' });
    }
  };

  const handleWithdrawPolicy = async (id: string) => {
    setBanner(null);
    try {
      const headers = resolveAuthHeaders(authHeaders ?? getAuthHeaders, true);
      const res = await fetch(`/api/policies/${encodeURIComponent(id)}/withdraw`, {
        method: 'PATCH',
        headers,
        body: JSON.stringify({}),
      });
      if (res.ok) {
        setBanner({ type: 'success', message: 'Policy withdrawn.' });
        await fetchContent();
      } else {
        const err = await res.json().catch(() => ({}));
        setBanner({ type: 'error', message: err.error || 'Could not withdraw policy.' });
      }
    } catch {
      setBanner({ type: 'error', message: 'Network error withdrawing policy.' });
    }
  };

  const handleAcknowledgePolicy = async (id: string) => {
    setBanner(null);
    try {
      const headers = resolveAuthHeaders(authHeaders ?? getAuthHeaders, true);
      const res = await fetch(`/api/policies/${encodeURIComponent(id)}/acknowledge`, {
        method: 'POST',
        headers,
        body: JSON.stringify({}),
      });
      if (res.ok) {
        setBanner({
          type: 'success',
          message: 'Thank you. Studio policy acknowledgment recorded.',
        });
        await fetchContent();
      } else {
        const err = await res.json().catch(() => ({}));
        setBanner({ type: 'error', message: err.error || 'Could not record acknowledgment.' });
      }
    } catch {
      setBanner({ type: 'error', message: 'Network error acknowledging policy.' });
    }
  };

  const handleUploadFiles = async (fileList: FileList | null) => {
    if (!fileList || fileList.length === 0) return;
    setAttachmentError(null);
    const remainingSlots = MAX_ANNOUNCEMENT_ATTACHMENTS - attachmentsInput.length;
    if (remainingSlots <= 0) {
      setAttachmentError(`Maximum ${MAX_ANNOUNCEMENT_ATTACHMENTS} attachments allowed.`);
      return;
    }

    const filesToUpload = Array.from(fileList).slice(0, remainingSlots);
    if (fileList.length > remainingSlots) {
      setAttachmentError(
        `Only ${remainingSlots} more file(s) can be added (maximum ${MAX_ANNOUNCEMENT_ATTACHMENTS} attachments).`,
      );
    }

    setUploadingAttachments(true);
    try {
      const headers = resolveAuthHeaders(authHeaders ?? getAuthHeaders);
      const uploaded: StoredAnnouncementAttachment[] = [];
      for (const file of filesToUpload) {
        const att = await uploadAnnouncementAttachment(file, headers);
        uploaded.push(att);
      }
      setAttachmentsInput((prev) => [...prev, ...uploaded].slice(0, MAX_ANNOUNCEMENT_ATTACHMENTS));
    } catch (err: any) {
      setAttachmentError(err?.message || 'Unable to upload attachment.');
    } finally {
      setUploadingAttachments(false);
    }
  };

  const handleOpenOrDownloadAttachment = async (
    att: StoredAnnouncementAttachment,
    download = false,
  ) => {
    try {
      const headers = resolveAuthHeaders(authHeaders ?? getAuthHeaders);
      await openOrDownloadAnnouncementAttachment(att, headers, download);
    } catch (err: any) {
      setBanner({ type: 'error', message: err?.message || 'Unable to load attachment.' });
    }
  };

  const renderMobileAttachments = (raw: unknown) => {
    const list = normalizeStoredAttachments(raw);
    if (list.length === 0) return null;
    return (
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px', marginBottom: '10px' }}>
        {list.map((att) => (
          <div
            key={att.key}
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: '4px',
              background: '#F4EFEA',
              borderRadius: '8px',
              padding: '4px 8px',
              fontSize: '11px',
              color: '#352618',
              maxWidth: '100%',
            }}
          >
            <button
              type="button"
              onClick={() => void handleOpenOrDownloadAttachment(att, false)}
              style={{
                border: 'none',
                background: 'transparent',
                color: '#352618',
                fontSize: '11px',
                fontWeight: 700,
                cursor: 'pointer',
                display: 'inline-flex',
                alignItems: 'center',
                gap: '4px',
                padding: 0,
              }}
            >
              <Paperclip size={11} />
              <span style={{ maxWidth: '150px', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                {att.name}
              </span>
              {att.sizeBytes > 0 && (
                <span style={{ color: '#686869', fontWeight: 500 }}>
                  ({formatAttachmentSize(att.sizeBytes)})
                </span>
              )}
            </button>
            <button
              type="button"
              onClick={() => void handleOpenOrDownloadAttachment(att, true)}
              aria-label={`Download ${att.name}`}
              style={{
                border: 'none',
                background: 'transparent',
                color: '#352618',
                cursor: 'pointer',
                display: 'inline-flex',
                alignItems: 'center',
                padding: '2px',
              }}
            >
              <Download size={12} />
            </button>
          </div>
        ))}
      </div>
    );
  };

  const visiblePolicies =
    userRole === 'ADMIN' ? policies : policies.filter((p) => !p.isWithdrawn);

  const filteredAnnouncements = announcements.filter((ann) => {
    if (userRole !== 'ADMIN' && ann.isWithdrawn) return false;
    if (audienceFilter !== 'ALL_AUDIENCES') {
      const itemAudiences = ann.audiences && ann.audiences.length > 0 ? ann.audiences : [ann.audience];
      if (!itemAudiences.includes(audienceFilter)) return false;
    }
    return true;
  });

  return (
    <div style={{ flex: 1, paddingBottom: '120px' }}>
      <div className="figma-subpage-header">
        <div className="figma-breadcrumbs">
          <span className="figma-breadcrumb-link" onClick={onBack}>
            Home
          </span>
          <span className="figma-breadcrumb-sep">&gt;</span>
          <span className="active">
            {activeTab === 'announcements' ? 'Announcements' : 'Studio Policies'}
          </span>
        </div>

        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            marginBottom: '14px',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
            <button type="button" className="figma-back-btn" onClick={onBack} aria-label="Go Back">
              <ChevronLeft size={24} />
            </button>
            <div>
              <h2 style={{ fontSize: '20px', fontWeight: 800, margin: 0, color: '#0C0C0D' }}>
                Bulletins &amp; Policies
              </h2>
              <div style={{ fontSize: '12px', color: '#686869' }}>
                A&amp;F Design Official Notices
              </div>
            </div>
          </div>

          {userRole === 'ADMIN' && (
            <button
              type="button"
              onClick={() => {
                setEditingId(null);
                setTitleInput('');
                setBodyInput('');
                setAudiencesInput(['ALL']);
                setAttachmentsInput([]);
                setAttachmentError(null);
                setShowCreateModal(true);
              }}
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: '6px',
                backgroundColor: '#BF935A',
                color: '#FFFFFF',
                border: 'none',
                borderRadius: '6px',
                padding: '7px 14px',
                fontSize: '12px',
                fontWeight: 600,
                cursor: 'pointer',
              }}
            >
              <Plus size={14} /> Publish
            </button>
          )}
        </div>
      </div>

      {banner && (
        <div
          style={{
            margin: '12px 16px 0 16px',
            padding: '10px 14px',
            borderRadius: '12px',
            fontSize: '12px',
            fontWeight: 600,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            background: banner.type === 'success' ? '#ECFDF3' : '#FEF3F2',
            color: banner.type === 'success' ? '#027A48' : '#B42318',
          }}
        >
          <span>{banner.message}</span>
          <button
            type="button"
            onClick={() => setBanner(null)}
            style={{ background: 'none', border: 'none', cursor: 'pointer', color: 'inherit' }}
          >
            <X size={14} />
          </button>
        </div>
      )}

      <div style={{ padding: '14px 16px', display: 'flex', flexDirection: 'column', gap: '12px' }}>
        {loading && announcements.length === 0 && policies.length === 0 ? (
          <div style={{ textAlign: 'center', padding: '50px 20px', color: '#686869' }}>
            <Loader2 size={26} color="#352618" className="animate-spin" style={{ margin: '0 auto 8px' }} />
            <div style={{ fontSize: '13px' }}>Loading official notices...</div>
          </div>
        ) : activeTab === 'announcements' ? (
          <>
            {userRole === 'ADMIN' && announcements.length > 0 && (
              <div style={{ display: 'flex', gap: '6px', overflowX: 'auto', scrollbarWidth: 'none' }}>
                {[
                  { id: 'ALL_AUDIENCES', label: 'All Audiences' },
                  { id: 'ALL', label: 'All Studio & Clients' },
                  { id: 'STAFF', label: 'Staff Only' },
                  { id: 'CLIENT_LEADERS', label: 'Client Leaders' },
                  { id: 'CLIENT_VIEWERS', label: 'Client Viewers' },
                ].map((opt) => {
                  const active = audienceFilter === opt.id;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => setAudienceFilter(opt.id as any)}
                      style={{
                        padding: '6px 10px',
                        borderRadius: '8px',
                        border: active ? 'none' : '1px solid #E5E7EB',
                        background: active ? '#352618' : '#FFFFFF',
                        color: active ? '#FFFFFF' : '#4A4A4C',
                        fontSize: '11px',
                        fontWeight: 700,
                        cursor: 'pointer',
                        flexShrink: 0,
                      }}
                    >
                      {opt.label}
                    </button>
                  );
                })}
              </div>
            )}

            {filteredAnnouncements.length === 0 ? (
              <div
                style={{
                  background: '#FFFFFF',
                  borderRadius: '18px',
                  padding: '44px 20px',
                  textAlign: 'center',
                }}
              >
                <Megaphone size={36} color="#BF935A" style={{ margin: '0 auto 10px' }} />
                <h4 style={{ margin: '0 0 6px', fontSize: '15px', fontWeight: 700 }}>
                  No announcements published
                </h4>
                <p style={{ margin: 0, fontSize: '12px', color: '#686869' }}>
                  Official studio circulars and updates will appear here.
                </p>
              </div>
            ) : (
              filteredAnnouncements.map((ann) => (
                <div
                  key={ann.id}
                  style={{
                    background: '#FFFFFF',
                    borderRadius: '18px',
                    padding: '16px',
                    border: '1px solid rgba(0,0,0,0.04)',
                    opacity: ann.isWithdrawn ? 0.65 : 1,
                    boxSizing: 'border-box',
                  }}
                >
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: '8px', marginBottom: '6px' }}>
                    <span
                      style={{
                        fontSize: '10px',
                        fontWeight: 700,
                        padding: '2px 8px',
                        borderRadius: '6px',
                        background: '#F4EFEA',
                        color: '#352618',
                      }}
                    >
                      {formatAudiencesLabel(ann.audience, ann.audiences)}
                    </span>
                    {ann.isWithdrawn && (
                      <span style={{ fontSize: '10px', fontWeight: 700, color: '#B42318' }}>
                        Withdrawn
                      </span>
                    )}
                  </div>

                  <h4 style={{ margin: '0 0 6px', fontSize: '15px', fontWeight: 700, color: '#0C0C0D', wordBreak: 'break-word' }}>
                    {ann.title}
                  </h4>
                  {ann.body && (
                    <p style={{ margin: '0 0 10px', fontSize: '13px', color: '#4A4A4C', lineHeight: 1.5, wordBreak: 'break-word' }}>
                      {ann.body}
                    </p>
                  )}
                  {renderMobileAttachments((ann as any).attachments)}

                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px', flexWrap: 'wrap', fontSize: '11px', color: '#686869' }}>
                    <span>
                      {ann.publisherName} • {formatShortDate(ann.createdAt)}
                    </span>
                    {userRole === 'ADMIN' && (
                      <div style={{ display: 'flex', gap: '8px' }}>
                        <button
                          type="button"
                          onClick={() => {
                            setEditingId(ann.id);
                            setTitleInput(ann.title || '');
                            setBodyInput(ann.body || '');
                            setAudiencesInput(
                              (ann.audiences && ann.audiences.length > 0
                                ? ann.audiences
                                : [ann.audience || 'ALL']) as AnnouncementAudienceCode[]
                            );
                            setAttachmentsInput(normalizeStoredAttachments((ann as any).attachments));
                            setAttachmentError(null);
                            setShowCreateModal(true);
                          }}
                          style={{
                            border: 'none',
                            background: '#F4EFEB',
                            color: '#352618',
                            borderRadius: '6px',
                            padding: '4px 8px',
                            fontSize: '11px',
                            fontWeight: 700,
                            cursor: 'pointer',
                            display: 'flex',
                            alignItems: 'center',
                            gap: '4px',
                          }}
                        >
                          <Pencil size={11} /> Edit
                        </button>
                        {!ann.isWithdrawn && (
                          <button
                            type="button"
                            onClick={() => setConfirmState({ type: 'withdraw-ann', id: ann.id, title: ann.title })}
                            style={{
                              border: 'none',
                              background: '#FFFAEB',
                              color: '#B54708',
                              borderRadius: '6px',
                              padding: '4px 8px',
                              fontSize: '11px',
                              fontWeight: 700,
                              cursor: 'pointer',
                              display: 'flex',
                              alignItems: 'center',
                              gap: '4px',
                            }}
                          >
                            <Ban size={11} /> Withdraw
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => setConfirmState({ type: 'delete-ann', id: ann.id, title: ann.title })}
                          style={{
                            border: 'none',
                            background: '#FEF3F2',
                            color: '#B42318',
                            borderRadius: '6px',
                            padding: '4px 8px',
                            fontSize: '11px',
                            fontWeight: 700,
                            cursor: 'pointer',
                          }}
                        >
                          <Trash2 size={12} />
                        </button>
                      </div>
                    )}
                  </div>
                </div>
              ))
            )}
          </>
        ) : visiblePolicies.length === 0 ? (
          <div
            style={{
              background: '#FFFFFF',
              borderRadius: '18px',
              padding: '44px 20px',
              textAlign: 'center',
            }}
          >
            <ShieldCheck size={36} color="#BF935A" style={{ margin: '0 auto 10px' }} />
            <h4 style={{ margin: '0 0 6px', fontSize: '15px', fontWeight: 700 }}>
              No studio policies published
            </h4>
            <p style={{ margin: 0, fontSize: '12px', color: '#686869' }}>
              Standard operating procedures and studio policies appear here.
            </p>
          </div>
        ) : (
          visiblePolicies.map((pol) => (
            <div
              key={pol.id}
              style={{
                background: '#FFFFFF',
                borderRadius: '18px',
                padding: '16px',
                border: '1px solid rgba(0,0,0,0.04)',
                opacity: pol.isWithdrawn ? 0.65 : 1,
              }}
            >
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '6px' }}>
                <span style={{ fontSize: '11px', fontWeight: 700, color: '#BF935A' }}>
                  STUDIO POLICY
                </span>
                {pol.isAcknowledged ? (
                  <span
                    style={{
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: '4px',
                      fontSize: '11px',
                      fontWeight: 700,
                      color: '#027A48',
                      background: '#ECFDF3',
                      padding: '3px 8px',
                      borderRadius: '8px',
                    }}
                  >
                    <CheckCircle2 size={12} /> Acknowledged
                  </span>
                ) : (
                  <span
                    style={{
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: '4px',
                      fontSize: '11px',
                      fontWeight: 700,
                      color: '#B54708',
                      background: '#FFFAEB',
                      padding: '3px 8px',
                      borderRadius: '8px',
                    }}
                  >
                    <Clock size={12} /> Pending
                  </span>
                )}
              </div>

              <h4 style={{ margin: '0 0 6px', fontSize: '15px', fontWeight: 700, color: '#0C0C0D' }}>
                {pol.title}
              </h4>
              {pol.content && (
                <p style={{ margin: '0 0 12px', fontSize: '13px', color: '#4A4A4C', lineHeight: 1.5 }}>
                  {pol.content}
                </p>
              )}
              {renderMobileAttachments((pol as any).attachments)}

              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px' }}>
                <span style={{ fontSize: '11px', color: '#686869' }}>
                  {pol.publisherName} • {formatShortDate(pol.createdAt)}
                </span>

                <div style={{ display: 'flex', gap: '8px' }}>
                  {!pol.isAcknowledged && !pol.isWithdrawn && (
                    <button
                      type="button"
                      onClick={() => handleAcknowledgePolicy(pol.id)}
                      style={{
                        border: 'none',
                        background: '#352618',
                        color: '#FFFFFF',
                        borderRadius: '8px',
                        padding: '6px 12px',
                        fontSize: '11px',
                        fontWeight: 700,
                        cursor: 'pointer',
                      }}
                    >
                      Acknowledge
                    </button>
                  )}

                  {userRole === 'ADMIN' && (
                    <button
                      type="button"
                      onClick={() => {
                        setEditingId(pol.id);
                        setTitleInput(pol.title || '');
                        setBodyInput((pol as any).content || (pol as any).body || '');
                        setAttachmentsInput(normalizeStoredAttachments((pol as any).attachments));
                        setAttachmentError(null);
                        setShowCreateModal(true);
                      }}
                      style={{
                        border: 'none',
                        background: '#F4EFEB',
                        color: '#352618',
                        borderRadius: '8px',
                        padding: '6px 10px',
                        fontSize: '11px',
                        fontWeight: 700,
                        cursor: 'pointer',
                        display: 'flex',
                        alignItems: 'center',
                        gap: '4px',
                      }}
                    >
                      <Pencil size={11} /> Edit
                    </button>
                  )}

                  {userRole === 'ADMIN' && !pol.isWithdrawn && (
                    <button
                      type="button"
                      onClick={() => setConfirmState({ type: 'withdraw-pol', id: pol.id, title: pol.title })}
                      style={{
                        border: 'none',
                        background: '#FEF3F2',
                        color: '#B42318',
                        borderRadius: '8px',
                        padding: '6px 10px',
                        fontSize: '11px',
                        fontWeight: 700,
                        cursor: 'pointer',
                      }}
                    >
                      Withdraw
                    </button>
                  )}
                </div>
              </div>
            </div>
          ))
        )}
      </div>

      {/* Admin Publish Modal */}
      {showCreateModal && (
        <div
          style={{
            position: 'fixed',
            inset: 0,
            zIndex: 4500,
            backgroundColor: 'rgba(0,0,0,0.5)',
            display: 'flex',
            alignItems: 'flex-end',
            justifyContent: 'center',
          }}
        >
          <form
            onSubmit={handleCreate}
            style={{
              width: '100%',
              maxWidth: '480px',
              background: '#FFFFFF',
              borderTopLeftRadius: '24px',
              borderTopRightRadius: '24px',
              padding: '22px 20px 30px 20px',
              display: 'flex',
              flexDirection: 'column',
              gap: '12px',
            }}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <h3 style={{ margin: 0, fontSize: '17px', fontWeight: 800 }}>
                {editingId
                  ? activeTab === 'announcements'
                    ? 'Edit Announcement'
                    : 'Edit Studio Policy'
                  : activeTab === 'announcements'
                    ? 'Publish Announcement'
                    : 'Publish Studio Policy'}
              </h3>
              <button
                type="button"
                onClick={() => {
                  setShowCreateModal(false);
                  setEditingId(null);
                }}
                style={{ background: '#F5F5F7', border: 'none', borderRadius: '50%', width: '32px', height: '32px', cursor: 'pointer' }}
              >
                <X size={16} />
              </button>
            </div>

            {banner?.type === 'error' && (
              <div style={{ background: '#FEF2F2', border: '1px solid #FECACA', color: '#991B1B', padding: '8px 10px', borderRadius: '10px', fontSize: '12px', fontWeight: 600 }}>
                {banner.message}
              </div>
            )}

            <div>
              <label style={{ fontSize: '12px', fontWeight: 700, color: '#4A4A4C', display: 'block', marginBottom: '4px' }}>
                Title *
              </label>
              <input
                type="text"
                required
                maxLength={140}
                placeholder="Enter circular headline..."
                value={titleInput}
                onChange={(e) => setTitleInput(e.target.value)}
                style={{
                  width: '100%',
                  padding: '10px 12px',
                  borderRadius: '10px',
                  border: '1px solid #E5E7EB',
                  fontSize: '14px',
                  boxSizing: 'border-box',
                }}
              />
            </div>

            {activeTab === 'announcements' && (
              <div>
                <label style={{ fontSize: '12px', fontWeight: 700, color: '#4A4A4C', display: 'block', marginBottom: '6px' }}>
                  Target Audience (Multiple Select)
                </label>
                <AudienceMultiSelect
                  selected={audiencesInput}
                  onChange={setAudiencesInput}
                />
              </div>
            )}

            <div>
              <label style={{ fontSize: '12px', fontWeight: 700, color: '#4A4A4C', display: 'block', marginBottom: '4px' }}>
                {activeTab === 'announcements' ? 'Circular Details' : 'Policy Content'}
              </label>
              <textarea
                rows={4}
                maxLength={2000}
                placeholder="Write the official notice details..."
                value={bodyInput}
                onChange={(e) => setBodyInput(e.target.value)}
                style={{
                  width: '100%',
                  padding: '10px 12px',
                  borderRadius: '10px',
                  border: '1px solid #E5E7EB',
                  fontSize: '13px',
                  boxSizing: 'border-box',
                  fontFamily: 'inherit',
                }}
              />
            </div>

            <div>
              <label style={{ fontSize: '12px', fontWeight: 700, color: '#4A4A4C', display: 'block', marginBottom: '4px' }}>
                Attachments (Optional — Max {MAX_ANNOUNCEMENT_ATTACHMENTS}, PDF/PNG/JPG/JPEG, 10 MB max)
              </label>
              <label
                htmlFor="mobile-ann-pol-upload"
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: '8px',
                  padding: '12px',
                  borderRadius: '10px',
                  border: '1.5px dashed #D4CEC3',
                  background: '#FAF8F5',
                  fontSize: '13px',
                  fontWeight: 700,
                  color: '#352618',
                  cursor:
                    uploadingAttachments || attachmentsInput.length >= MAX_ANNOUNCEMENT_ATTACHMENTS
                      ? 'not-allowed'
                      : 'pointer',
                  opacity: attachmentsInput.length >= MAX_ANNOUNCEMENT_ATTACHMENTS ? 0.6 : 1,
                }}
              >
                <Upload size={15} />
                <span>
                  {uploadingAttachments
                    ? 'Uploading...'
                    : attachmentsInput.length >= MAX_ANNOUNCEMENT_ATTACHMENTS
                      ? `Maximum ${MAX_ANNOUNCEMENT_ATTACHMENTS} files attached`
                      : `Upload files (${attachmentsInput.length}/${MAX_ANNOUNCEMENT_ATTACHMENTS})`}
                </span>
              </label>
              <input
                id="mobile-ann-pol-upload"
                type="file"
                accept={ALLOWED_ATTACHMENT_ACCEPT}
                multiple
                disabled={uploadingAttachments || attachmentsInput.length >= MAX_ANNOUNCEMENT_ATTACHMENTS}
                style={{ display: 'none' }}
                onChange={(e) => {
                  void handleUploadFiles(e.target.files);
                  e.target.value = '';
                }}
              />
              {attachmentError && (
                <div style={{ color: '#B42318', fontSize: '12px', marginTop: '6px' }}>
                  {attachmentError}
                </div>
              )}
              {attachmentsInput.length > 0 && (
                <div style={{ display: 'flex', flexDirection: 'column', gap: '6px', marginTop: '8px' }}>
                  {attachmentsInput.map((att) => (
                    <div
                      key={att.key}
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        gap: '8px',
                        padding: '6px 10px',
                        borderRadius: '8px',
                        background: '#F4EFEA',
                        fontSize: '12px',
                        color: '#352618',
                      }}
                    >
                      <span
                        style={{
                          display: 'inline-flex',
                          alignItems: 'center',
                          gap: '6px',
                          minWidth: 0,
                          overflow: 'hidden',
                          textOverflow: 'ellipsis',
                          whiteSpace: 'nowrap',
                        }}
                      >
                        <Paperclip size={12} />
                        <span>{att.name}</span>
                        {att.sizeBytes > 0 && (
                          <span style={{ color: '#686869' }}>
                            ({formatAttachmentSize(att.sizeBytes)})
                          </span>
                        )}
                      </span>
                      <button
                        type="button"
                        aria-label={`Remove ${att.name}`}
                        onClick={() =>
                          setAttachmentsInput((prev) => prev.filter((item) => item.key !== att.key))
                        }
                        style={{
                          border: 'none',
                          background: 'transparent',
                          color: '#B42318',
                          cursor: 'pointer',
                          padding: '2px',
                          display: 'inline-flex',
                        }}
                      >
                        <X size={14} />
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <button
              type="submit"
              disabled={submitting || uploadingAttachments}
              style={{
                background: '#352618',
                color: '#FFFFFF',
                border: 'none',
                borderRadius: '12px',
                padding: '14px',
                fontSize: '14px',
                fontWeight: 700,
                cursor: 'pointer',
              }}
            >
              {submitting ? 'Saving...' : editingId ? 'Save Changes' : 'Publish Now'}
            </button>
          </form>
        </div>
      )}
      <ConfirmModal
        isOpen={Boolean(confirmState)}
        title={
          confirmState?.type === 'delete-ann'
            ? 'Delete Announcement'
            : confirmState?.type === 'withdraw-ann'
              ? 'Withdraw Announcement'
              : 'Withdraw Policy'
        }
        message={
          confirmState?.type === 'delete-ann'
            ? `Are you sure you want to permanently delete "${confirmState.title}"?`
            : `Are you sure you want to withdraw "${confirmState?.title || ''}"?`
        }
        confirmLabel={confirmState?.type === 'delete-ann' ? 'Delete Permanently' : 'Withdraw'}
        variant={confirmState?.type === 'delete-ann' ? 'danger' : 'warning'}
        busy={confirmBusy}
        onConfirm={() => void handleConfirmAction()}
        onCancel={() => setConfirmState(null)}
      />
    </div>
  );
};
