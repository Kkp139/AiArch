import React, { useState, useEffect, useMemo, useCallback } from 'react';
import { useRealtimeSync } from '../../hooks/useRealtimeSync';
import { formatDateDDMMYYYY, formatDateTimeDDMMYYYY, getTodayIstYmd } from '../../utils/dateFormat';
import {
  Bell,
  FileText,
  Plus,
  CheckCircle,
  AlertCircle,
  ExternalLink,
  ShieldAlert,
  Users,
  EyeOff,
  Edit3,
  RefreshCw,
  Search,
  Calendar,
  Paperclip,
  ChevronLeft,
  ChevronRight,
  ArrowRight,
  X,
  Upload,
  Download,
  Trash2,
} from 'lucide-react';
import { ConfirmModal } from '../../components/shared/ConfirmModal';
import { MultiSelectDropdown } from '../../components/shared/MultiSelectDropdown';
import { SearchableSelect } from '../../components/shared/SearchableSelect';
import { CalendarDatePicker } from '../../components/shared/CalendarDatePicker';
import { ToastBanner } from '../../components/shared/ToastBanner';
import { UserRole } from '../../context/AuthContext';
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
} from '../../components/shared/AudienceMultiSelect';
import { RichLinkText } from '../../components/shared/RichLinkText';
import { splitTextWithVaultLinks, type VaultDeepLinkTarget } from '../../utils/deepLink';

export interface AnnouncementItem {
  id: string;
  title: string;
  body?: string | null;
  audience: string;
  audiences?: string[];
  projectIds?: string[];
  projects?: Array<{ id: string; projectCode?: string; name?: string }>;
  attachments?: any;
  isWithdrawn: boolean;
  publisherName: string;
  publisherRole: string;
  createdAt: string;
}

export interface StudioPolicyItem {
  id: string;
  title: string;
  content?: string | null;
  attachments?: any;
  isWithdrawn: boolean;
  publisherName: string;
  createdAt: string;
  isAcknowledged: boolean;
  acknowledgedAt?: string | null;
}

export interface AnnouncementsPoliciesProps {
  userRole: UserRole;
  authHeaders: Record<string, string> | (() => Record<string, string>);
  initialSection?: 'announcements' | 'policies';
  projects?: Array<{ id: string; projectCode: string; name: string; status?: string }>;
  onOpenDeepLink?: (target: VaultDeepLinkTarget, rawUrl: string) => void;
}

type AnnouncementAudienceValue = 'ALL' | 'STAFF' | 'CLIENT_LEADERS' | 'CLIENT_VIEWERS' | 'AGENCIES';

const AUDIENCE_LABELS: Record<string, string> = {
  ALL: 'All Studio & Clients',
  STAFF: 'Studio Staff Only',
  CLIENT_LEADERS: 'Client Leaders',
  CLIENT_VIEWERS: 'Client Viewers',
  AGENCIES: 'Agencies',
  STAFF_ONLY: 'Studio Staff Only',
  CLIENTS_ONLY: 'Clients Only',
};

const PAGE_SIZE = 8;

function resolveHeaders(
  authHeaders: Record<string, string> | (() => Record<string, string>),
): Record<string, string> {
  const raw = typeof authHeaders === 'function' ? authHeaders() : authHeaders;
  return {
    'Content-Type': 'application/json',
    ...raw,
  };
}

function getAudiencePillClass(audience: string): string {
  switch (audience) {
    case 'STAFF':
    case 'STAFF_ONLY':
      return 'blue';
    case 'CLIENT_LEADERS':
    case 'CLIENT_VIEWERS':
    case 'AGENCIES':
    case 'CLIENTS_ONLY':
      return 'gold';
    default:
      return 'neutral';
  }
}

function getAudienceLabel(audience: string): string {
  return AUDIENCE_LABELS[audience] || audience.replace(/_/g, ' ');
}

function formatDisplayDate(iso: string): string {
  return formatDateDDMMYYYY(iso, iso);
}

function formatDisplayDateTime(iso: string): string {
  return formatDateTimeDDMMYYYY(iso, iso);
}

function toIstDateKey(iso: string): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(d);
}

function getTodayIstKey(): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date());
}

export function AnnouncementsPolicies({
  userRole,
  authHeaders,
  initialSection = 'announcements',
  projects = [],
  onOpenDeepLink,
}: AnnouncementsPoliciesProps) {
  const isAdmin = userRole === 'ADMIN';

  const [activeSubTab, setActiveSubTab] = useState<'announcements' | 'policies'>(initialSection);
  const [announcements, setAnnouncements] = useState<AnnouncementItem[]>([]);
  const [policies, setPolicies] = useState<StudioPolicyItem[]>([]);
  const [isLoading, setIsLoading] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  // Filters
  const [searchQuery, setSearchQuery] = useState('');
  const [announcementStatusTab, setAnnouncementStatusTab] = useState<'ALL' | 'PUBLISHED' | 'WITHDRAWN'>('ALL');
  const [audienceFilter, setAudienceFilter] = useState<string>('ALL_AUDIENCES');
  const [projectFilter, setProjectFilter] = useState<string>('ALL_PROJECTS');
  const [todayOnly, setTodayOnly] = useState(false);
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [policyStatusTab, setPolicyStatusTab] = useState<'ALL' | 'PENDING' | 'ACKNOWLEDGED' | 'WITHDRAWN'>('ALL');
  const [policyPage, setPolicyPage] = useState(1);

  const [banner, setBanner] = useState<{ type: 'success' | 'error' | 'info'; text: string } | null>(
    null,
  );

  // Detail View Modals
  const [viewingAnnouncement, setViewingAnnouncement] = useState<AnnouncementItem | null>(null);
  const [viewingPolicy, setViewingPolicy] = useState<StudioPolicyItem | null>(null);

  // Create / Edit Announcement Modal
  const [announcementModalMode, setAnnouncementModalMode] = useState<'create' | 'edit' | null>(
    null,
  );
  const [editingAnnouncementId, setEditingAnnouncementId] = useState<string | null>(null);
  const [annTitle, setAnnTitle] = useState('');
  const [annBody, setAnnBody] = useState('');
  const [annAudiences, setAnnAudiences] = useState<AnnouncementAudienceCode[]>(['ALL']);
  const [annProjectIds, setAnnProjectIds] = useState<string[]>([]);
  const [annAttachments, setAnnAttachments] = useState<StoredAnnouncementAttachment[]>([]);

  // Create / Edit Policy Modal
  const [policyModalMode, setPolicyModalMode] = useState<'create' | 'edit' | null>(null);
  const [editingPolicyId, setEditingPolicyId] = useState<string | null>(null);
  const [polTitle, setPolTitle] = useState('');
  const [polContent, setPolContent] = useState('');
  const [polAttachments, setPolAttachments] = useState<StoredAnnouncementAttachment[]>([]);

  const [uploadingAttachments, setUploadingAttachments] = useState(false);
  const [attachmentError, setAttachmentError] = useState<string | null>(null);

  // Withdraw confirmation modal
  const [withdrawTarget, setWithdrawTarget] = useState<{
    kind: 'announcement' | 'policy';
    id: string;
    title: string;
  } | null>(null);

  useEffect(() => {
    setActiveSubTab(initialSection);
  }, [initialSection]);

  useEffect(() => {
    setPolicyPage(1);
  }, [searchQuery, policyStatusTab, todayOnly, dateFrom, dateTo]);

  const fetchAll = useCallback(async () => {
    setIsLoading(true);
    try {
      const headers = resolveHeaders(authHeaders);
      const [annRes, polRes] = await Promise.all([
        fetch('/api/announcements', { headers }),
        fetch('/api/policies', { headers }),
      ]);

      if (annRes.ok) {
        const data = await annRes.json();
        const rows = Array.isArray(data) ? data : data.announcements || data.items || [];
        setAnnouncements(rows);
      }

      if (polRes.ok) {
        const data = await polRes.json();
        const rows = Array.isArray(data) ? data : data.policies || data.items || [];
        setPolicies(rows);
      }
    } catch (err: any) {
      setBanner({
        type: 'error',
        text: err?.message || 'Unable to fetch studio announcements and policies.',
      });
    } finally {
      setIsLoading(false);
    }
  }, [authHeaders]);

  useEffect(() => {
    void fetchAll();
  }, [fetchAll]);

  useRealtimeSync(['announcements', 'policies'], () => {
    void fetchAll();
  });

  const getAnnouncementProjectPills = useCallback(
    (item: AnnouncementItem): Array<{ id: string; code: string; name?: string }> => {
      if (Array.isArray(item.projects) && item.projects.length > 0) {
        return item.projects.map((p) => {
          const found = projects.find((pr) => pr.id === p.id);
          return {
            id: p.id,
            code: p.projectCode || found?.projectCode || p.id,
            name: p.name || found?.name,
          };
        });
      }
      if (Array.isArray(item.projectIds) && item.projectIds.length > 0) {
        return item.projectIds.map((pid) => {
          const found = projects.find((pr) => pr.id === pid || pr.projectCode === pid);
          return {
            id: pid,
            code: found?.projectCode || pid,
            name: found?.name,
          };
        });
      }
      return [];
    },
    [projects],
  );

  const filteredAnnouncements = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const todayKey = todayOnly ? getTodayIstKey() : '';
    return announcements.filter((a) => {
      if (!isAdmin && a.isWithdrawn) return false;
      if (announcementStatusTab === 'PUBLISHED' && a.isWithdrawn) return false;
      if (announcementStatusTab === 'WITHDRAWN' && !a.isWithdrawn) return false;
      const itemDate = toIstDateKey(a.createdAt);
      if (todayOnly) {
        if (itemDate !== todayKey) return false;
      } else {
        if (dateFrom && itemDate < dateFrom) return false;
        if (dateTo && itemDate > dateTo) return false;
      }
      if (audienceFilter !== 'ALL_AUDIENCES') {
        const list = Array.isArray(a.audiences) && a.audiences.length > 0 ? a.audiences : [a.audience];
        if (!list.includes(audienceFilter)) return false;
      }
      const itemProjects = getAnnouncementProjectPills(a);
      if (projectFilter !== 'ALL_PROJECTS') {
        const matchesProject = itemProjects.some(
          (p) => p.id === projectFilter || p.code === projectFilter,
        );
        if (!matchesProject) return false;
      }
      if (q) {
        const hay = [
          a.title,
          a.body || '',
          a.publisherName,
          formatAudiencesLabel(a.audience, a.audiences),
          itemProjects.length === 0 ? 'studio-wide' : itemProjects.map((p) => `${p.code} ${p.name || ''}`).join(' '),
        ]
          .join(' ')
          .toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [announcements, searchQuery, announcementStatusTab, audienceFilter, projectFilter, todayOnly, dateFrom, dateTo, isAdmin, getAnnouncementProjectPills]);

  const filteredPolicies = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const todayKey = todayOnly ? getTodayIstKey() : '';
    return policies.filter((p) => {
      if (!isAdmin && p.isWithdrawn) return false;
      if (policyStatusTab === 'PENDING' && (p.isWithdrawn || p.isAcknowledged)) return false;
      if (policyStatusTab === 'ACKNOWLEDGED' && (p.isWithdrawn || !p.isAcknowledged)) return false;
      if (policyStatusTab === 'WITHDRAWN' && !p.isWithdrawn) return false;
      const itemDate = toIstDateKey(p.createdAt);
      if (todayOnly) {
        if (itemDate !== todayKey) return false;
      } else {
        if (dateFrom && itemDate < dateFrom) return false;
        if (dateTo && itemDate > dateTo) return false;
      }
      if (q) {
        const hay = [p.title, p.content || '', p.publisherName].join(' ').toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [policies, searchQuery, policyStatusTab, todayOnly, dateFrom, dateTo, isAdmin]);

  const policyTotalPages = Math.max(1, Math.ceil(filteredPolicies.length / PAGE_SIZE));
  const safePolicyPage = Math.min(policyPage, policyTotalPages);
  const paginatedPolicies = useMemo(() => {
    const start = (safePolicyPage - 1) * PAGE_SIZE;
    return filteredPolicies.slice(start, start + PAGE_SIZE);
  }, [filteredPolicies, safePolicyPage]);

  const metrics = useMemo(() => {
    const activeAnnouncements = announcements.filter((a) => !a.isWithdrawn).length;
    const activePolicies = policies.filter((p) => !p.isWithdrawn);
    const withdrawnPolicies = policies.filter((p) => p.isWithdrawn).length;
    const acknowledged = activePolicies.filter((p) => p.isAcknowledged).length;
    const pendingAck = activePolicies.length - acknowledged;
    return {
      totalAnnouncements: announcements.length,
      activeAnnouncements,
      withdrawnAnnouncements: announcements.length - activeAnnouncements,
      totalPolicies: policies.length,
      activePolicies: activePolicies.length,
      withdrawnPolicies,
      acknowledged,
      pendingAck,
    };
  }, [announcements, policies]);

  const openCreateAnnouncement = () => {
    setAnnouncementModalMode('create');
    setEditingAnnouncementId(null);
    setAnnTitle('');
    setAnnBody('');
    setAnnAudiences(['ALL']);
    setAnnProjectIds([]);
    setAnnAttachments([]);
    setAttachmentError(null);
  };

  const openEditAnnouncement = (item: AnnouncementItem) => {
    setAnnouncementModalMode('edit');
    setEditingAnnouncementId(item.id);
    setAnnTitle(item.title);
    setAnnBody(item.body || '');
    const rawList = Array.isArray(item.audiences) && item.audiences.length > 0 ? item.audiences : [item.audience];
    const validList = rawList.filter((v): v is AnnouncementAudienceCode =>
      ['ALL', 'STAFF', 'CLIENT_LEADERS', 'CLIENT_VIEWERS', 'AGENCIES'].includes(v)
    );
    setAnnAudiences(validList.length > 0 ? validList : ['ALL']);
    const existingProjectIds = Array.isArray(item.projectIds)
      ? item.projectIds
      : Array.isArray(item.projects)
        ? item.projects.map((p) => p.id)
        : [];
    setAnnProjectIds(existingProjectIds);
    setAnnAttachments(normalizeStoredAttachments(item.attachments));
    setAttachmentError(null);
  };

  const handleUploadFiles = async (
    fileList: FileList | null,
    current: StoredAnnouncementAttachment[],
    setter: React.Dispatch<React.SetStateAction<StoredAnnouncementAttachment[]>>,
  ) => {
    if (!fileList || fileList.length === 0) return;
    setAttachmentError(null);
    const remainingSlots = MAX_ANNOUNCEMENT_ATTACHMENTS - current.length;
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
      const headers = resolveHeaders(authHeaders);
      const uploaded: StoredAnnouncementAttachment[] = [];
      for (const file of filesToUpload) {
        const att = await uploadAnnouncementAttachment(file, headers);
        uploaded.push(att);
      }
      setter((prev) => [...prev, ...uploaded].slice(0, MAX_ANNOUNCEMENT_ATTACHMENTS));
    } catch (err: any) {
      setAttachmentError(err?.message || 'Unable to upload attachment.');
    } finally {
      setUploadingAttachments(false);
    }
  };

  const handleSaveAnnouncement = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!annTitle.trim()) {
      setBanner({ type: 'error', text: 'Announcement headline is required.' });
      return;
    }
    setSubmitting(true);
    setBanner(null);
    try {
      const isEdit = announcementModalMode === 'edit' && editingAnnouncementId;
      const url = isEdit ? `/api/announcements/${editingAnnouncementId}` : '/api/announcements';
      const method = isEdit ? 'PATCH' : 'POST';

      const res = await fetch(url, {
        method,
        headers: resolveHeaders(authHeaders),
        body: JSON.stringify({
          title: annTitle.trim(),
          body: annBody.trim() || (isEdit ? null : undefined),
          audience: annAudiences[0] || 'ALL',
          audiences: annAudiences,
          projectIds: annProjectIds,
          attachments: annAttachments,
        }),
      });
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        throw new Error(err.error || 'Failed to save announcement');
      }
      setAnnouncementModalMode(null);
      setBanner({
        type: 'success',
        text: isEdit ? 'Announcement updated.' : 'Studio announcement published.',
      });
      await fetchAll();
    } catch (err: any) {
      setBanner({ type: 'error', text: err?.message || 'Unable to publish announcement.' });
    } finally {
      setSubmitting(false);
    }
  };

  const openCreatePolicy = () => {
    setPolicyModalMode('create');
    setEditingPolicyId(null);
    setPolTitle('');
    setPolContent('');
    setPolAttachments([]);
    setAttachmentError(null);
  };

  const openEditPolicy = (item: StudioPolicyItem) => {
    setPolicyModalMode('edit');
    setEditingPolicyId(item.id);
    setPolTitle(item.title);
    setPolContent(item.content || '');
    setPolAttachments(normalizeStoredAttachments(item.attachments));
    setAttachmentError(null);
  };

  const handleSavePolicy = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!polTitle.trim()) {
      setBanner({ type: 'error', text: 'Policy title is required.' });
      return;
    }
    setSubmitting(true);
    setBanner(null);
    try {
      const isEdit = policyModalMode === 'edit' && editingPolicyId;
      const url = isEdit ? `/api/policies/${editingPolicyId}` : '/api/policies';
      const method = isEdit ? 'PATCH' : 'POST';

      const res = await fetch(url, {
        method,
        headers: resolveHeaders(authHeaders),
        body: JSON.stringify({
          title: polTitle.trim(),
          content: polContent.trim() || (isEdit ? null : undefined),
          attachments: polAttachments,
        }),
      });
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        throw new Error(err.error || 'Failed to save policy');
      }
      setPolicyModalMode(null);
      setBanner({
        type: 'success',
        text: isEdit ? 'Studio policy updated.' : 'Studio policy published.',
      });
      await fetchAll();
    } catch (err: any) {
      setBanner({ type: 'error', text: err?.message || 'Unable to publish policy.' });
    } finally {
      setSubmitting(false);
    }
  };

  const handleConfirmWithdraw = async () => {
    if (!withdrawTarget) return;
    setSubmitting(true);
    setBanner(null);
    try {
      const endpoint =
        withdrawTarget.kind === 'announcement'
          ? `/api/announcements/${withdrawTarget.id}/withdraw`
          : `/api/policies/${withdrawTarget.id}/withdraw`;
      const res = await fetch(endpoint, {
        method: 'PATCH',
        headers: resolveHeaders(authHeaders),
      });
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        throw new Error(err.error || 'Failed to withdraw item');
      }
      setWithdrawTarget(null);
      setBanner({
        type: 'info',
        text: `Withdrew "${withdrawTarget.title}".`,
      });
      await fetchAll();
    } catch (err: any) {
      setBanner({ type: 'error', text: err?.message || 'Withdrawal failed.' });
    } finally {
      setSubmitting(false);
    }
  };

  const [deleteAnnouncementTarget, setDeleteAnnouncementTarget] = useState<AnnouncementItem | null>(null);

  const handleDeleteAnnouncement = (item: AnnouncementItem) => {
    setDeleteAnnouncementTarget(item);
  };

  const confirmDeleteAnnouncement = async () => {
    if (!deleteAnnouncementTarget) return;
    const item = deleteAnnouncementTarget;
    setSubmitting(true);
    setBanner(null);
    try {
      const res = await fetch(`/api/announcements/${item.id}`, {
        method: 'DELETE',
        headers: resolveHeaders(authHeaders),
      });
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        throw new Error(err.error || 'Failed to delete announcement');
      }
      setDeleteAnnouncementTarget(null);
      setBanner({ type: 'success', text: 'Announcement deleted.' });
      await fetchAll();
    } catch (err: any) {
      setBanner({ type: 'error', text: err?.message || 'Unable to delete announcement.' });
    } finally {
      setSubmitting(false);
    }
  };

  const handleAcknowledgePolicy = async (policy: StudioPolicyItem) => {
    setSubmitting(true);
    setBanner(null);
    try {
      const res = await fetch(`/api/policies/${policy.id}/acknowledge`, {
        method: 'POST',
        headers: resolveHeaders(authHeaders),
        body: JSON.stringify({}),
      });
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        throw new Error(err.error || 'Failed to acknowledge policy');
      }
      setBanner({
        type: 'success',
        text: `Acknowledged "${policy.title}".`,
      });
      if (viewingPolicy?.id === policy.id) {
        setViewingPolicy({ ...policy, isAcknowledged: true, acknowledgedAt: new Date().toISOString() });
      }
      await fetchAll();
    } catch (err: any) {
      setBanner({ type: 'error', text: err?.message || 'Acknowledgment failed.' });
    } finally {
      setSubmitting(false);
    }
  };

  const handleOpenOrDownloadAttachment = async (
    att: StoredAnnouncementAttachment,
    download = false,
  ) => {
    try {
      await openOrDownloadAnnouncementAttachment(att, resolveHeaders(authHeaders), download);
    } catch (err: any) {
      setBanner({ type: 'error', text: err?.message || 'Unable to load attachment.' });
    }
  };

  const renderAttachments = (attachments: any) => {
    const normalized = normalizeStoredAttachments(attachments);
    if (normalized.length === 0) return null;
    return (
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, marginTop: 10 }}>
        {normalized.map((att) => (
          <div
            key={att.key}
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: 4,
              background: '#F8F6F2',
              border: '1px solid var(--desk-border)',
              borderRadius: 8,
              padding: '4px 8px',
            }}
          >
            <button
              type="button"
              className="desk-btn desk-btn-sm desk-btn-secondary"
              style={{ border: 'none', background: 'transparent', padding: '2px 4px' }}
              onClick={() => void handleOpenOrDownloadAttachment(att, false)}
              title={`Open ${att.name}`}
            >
              <Paperclip size={13} />
              <span>{att.name}</span>
              {att.sizeBytes > 0 && (
                <span style={{ color: 'var(--desk-text-muted)', fontSize: 11 }}>
                  ({formatAttachmentSize(att.sizeBytes)})
                </span>
              )}
            </button>
            <button
              type="button"
              className="desk-btn desk-btn-sm desk-btn-secondary"
              style={{ border: 'none', background: 'transparent', padding: '2px 4px' }}
              onClick={() => void handleOpenOrDownloadAttachment(att, true)}
              title={`Download ${att.name}`}
            >
              <Download size={13} />
            </button>
          </div>
        ))}
      </div>
    );
  };

  const renderAttachmentUploader = (
    list: StoredAnnouncementAttachment[],
    setter: React.Dispatch<React.SetStateAction<StoredAnnouncementAttachment[]>>,
    inputId: string,
  ) => (
    <div className="desk-form-group">
      <label>
        Attachments (Optional — Max {MAX_ANNOUNCEMENT_ATTACHMENTS} files, PDF/PNG/JPG/JPEG, up to 10 MB each)
      </label>
      <label
        htmlFor={inputId}
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          gap: 8,
          padding: '12px 14px',
          border: '1.5px dashed var(--desk-border-strong, #D4CEC3)',
          borderRadius: 10,
          background: '#FAF8F5',
          cursor:
            uploadingAttachments || list.length >= MAX_ANNOUNCEMENT_ATTACHMENTS
              ? 'not-allowed'
              : 'pointer',
          opacity: list.length >= MAX_ANNOUNCEMENT_ATTACHMENTS ? 0.6 : 1,
          fontSize: 13,
          fontWeight: 600,
          color: 'var(--desk-text-primary)',
        }}
      >
        <Upload size={15} />
        <span>
          {uploadingAttachments
            ? 'Uploading...'
            : list.length >= MAX_ANNOUNCEMENT_ATTACHMENTS
              ? `Maximum ${MAX_ANNOUNCEMENT_ATTACHMENTS} files attached`
              : `Click to upload files (${list.length}/${MAX_ANNOUNCEMENT_ATTACHMENTS})`}
        </span>
      </label>
      <input
        id={inputId}
        type="file"
        accept={ALLOWED_ATTACHMENT_ACCEPT}
        multiple
        disabled={uploadingAttachments || list.length >= MAX_ANNOUNCEMENT_ATTACHMENTS}
        style={{ display: 'none' }}
        onChange={(e) => {
          void handleUploadFiles(e.target.files, list, setter);
          e.target.value = '';
        }}
      />
      {attachmentError && (
        <div style={{ color: '#B42318', fontSize: 12, marginTop: 6 }}>{attachmentError}</div>
      )}
      {list.length > 0 && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 6, marginTop: 8 }}>
          {list.map((att) => (
            <div
              key={att.key}
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: 8,
                padding: '6px 10px',
                background: '#F8F6F2',
                border: '1px solid var(--desk-border)',
                borderRadius: 8,
                fontSize: 12.5,
              }}
            >
              <span
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: 6,
                  minWidth: 0,
                  overflow: 'hidden',
                  textOverflow: 'ellipsis',
                  whiteSpace: 'nowrap',
                }}
              >
                <Paperclip size={13} />
                <span>{att.name}</span>
                {att.sizeBytes > 0 && (
                  <span style={{ color: 'var(--desk-text-muted)' }}>
                    ({formatAttachmentSize(att.sizeBytes)})
                  </span>
                )}
              </span>
              <button
                type="button"
                className="desk-btn-close"
                aria-label={`Remove ${att.name}`}
                onClick={() => setter((prev) => prev.filter((item) => item.key !== att.key))}
              >
                <X size={14} />
              </button>
            </div>
          ))}
        </div>
      )}
    </div>
  );

  return (
    <div>
      {/* Action Header (Title & Subtitle removed) */}
      <div className="desk-page-header" style={{ justifyContent: 'flex-end' }}>
        <div className="desk-header-actions">
          <button
            type="button"
            className="desk-btn desk-btn-secondary"
            onClick={() => void fetchAll()}
            disabled={isLoading}
          >
            <RefreshCw size={15} />
            <span>{isLoading ? 'Refreshing...' : 'Refresh'}</span>
          </button>
          {isAdmin && activeSubTab === 'announcements' && (
            <button
              type="button"
              className="desk-btn desk-btn-primary"
              onClick={openCreateAnnouncement}
            >
              <Plus size={16} />
              <span>Create announcement</span>
            </button>
          )}
          {isAdmin && activeSubTab === 'policies' && (
            <button
              type="button"
              className="desk-btn desk-btn-primary"
              onClick={openCreatePolicy}
            >
              <Plus size={16} />
              <span>Add Policy</span>
            </button>
          )}
        </div>
      </div>

      <ToastBanner message={banner?.text} type={banner?.type} onDismiss={() => setBanner(null)} />

      {/* Policies Summary Cards (matching Figma 934:50068 - 3 cards) */}
      {activeSubTab === 'policies' && (
        <div
          className="desk-metrics-row"
          style={{ gridTemplateColumns: 'repeat(3, minmax(0, 1fr))' }}
        >
          <div className="desk-metric-tile">
            <div className="desk-metric-tile-icon gold">
              <FileText size={18} />
            </div>
            <div>
              <div className="desk-metric-tile-label">Total Policies</div>
              <div className="desk-metric-tile-value">{metrics.totalPolicies}</div>
              <div className="desk-metric-tile-sub">Studio governance documents</div>
            </div>
          </div>
          <div className="desk-metric-tile">
            <div className="desk-metric-tile-icon green">
              <CheckCircle size={18} />
            </div>
            <div>
              <div className="desk-metric-tile-label">Published</div>
              <div className="desk-metric-tile-value">{metrics.activePolicies}</div>
              <div className="desk-metric-tile-sub">
                {metrics.acknowledged} acknowledged by you
              </div>
            </div>
          </div>
          <div className="desk-metric-tile">
            <div className="desk-metric-tile-icon amber">
              <AlertCircle size={18} />
            </div>
            <div>
              <div className="desk-metric-tile-label">
                {isAdmin ? 'Withdrawn' : 'Pending'}
              </div>
              <div className="desk-metric-tile-value">
                {isAdmin ? metrics.withdrawnPolicies : metrics.pendingAck}
              </div>
              <div className="desk-metric-tile-sub">
                {isAdmin ? 'Archived studio policies' : 'Awaiting read confirmation'}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Tabs + Filters Bar (Strictly separated: no Policies in Announcements, no Announcements in Policies) */}
      <div
        className="desk-tabs-bar"
        style={{
          flexWrap: 'wrap',
          gap: 12,
          borderBottom: '1px solid #E0EAF4',
          paddingBottom: 12,
          marginBottom: 20,
        }}
      >
        <div className="desk-header-actions" style={{ flexWrap: 'wrap' }}>
          <button
            type="button"
            className={`desk-pill-tab ${todayOnly ? 'active' : ''}`}
            aria-pressed={todayOnly}
            onClick={() => {
              setTodayOnly((prev) => !prev);
              setDateFrom('');
              setDateTo('');
            }}
          >
            Today
          </button>
          {activeSubTab === 'announcements' && projects.length > 0 && (
            <div style={{ width: 205 }}>
              <SearchableSelect
                compact
                ariaLabel="Filter by project"
                testId="ann-project-filter"
                value={projectFilter}
                onChange={(nextVal) => setProjectFilter(nextVal)}
                placeholder="All Projects"
                searchPlaceholder="Search project..."
                options={[
                  { value: 'ALL_PROJECTS', label: 'All Projects' },
                  ...projects.map((p) => ({
                    value: p.id,
                    label: `${p.projectCode} · ${p.name}`,
                    subLabel: p.projectCode,
                  })),
                ]}
              />
            </div>
          )}
          <div style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
            <div style={{ width: 140 }}>
              <CalendarDatePicker
                compact
                allowClear
                ariaLabel="Filter from date"
                testId="ann-pol-from-date-filter"
                placeholder="From (DD-MM-YYYY)"
                value={dateFrom}
                max={dateTo && dateTo < getTodayIstYmd() ? dateTo : getTodayIstYmd()}
                onChange={(val) => {
                  const today = getTodayIstYmd();
                  const clamped = val && val > today ? today : val;
                  setDateFrom(clamped);
                  if (clamped) setTodayOnly(false);
                }}
              />
            </div>
            <span style={{ fontSize: 12, color: '#686869', fontWeight: 600 }}>to</span>
            <div style={{ width: 140 }}>
              <CalendarDatePicker
                compact
                allowClear
                ariaLabel="Filter to date"
                testId="ann-pol-to-date-filter"
                placeholder="To (DD-MM-YYYY)"
                value={dateTo}
                min={dateFrom || undefined}
                max={getTodayIstYmd()}
                onChange={(val) => {
                  const today = getTodayIstYmd();
                  const clamped = val && val > today ? today : val;
                  setDateTo(clamped);
                  if (clamped) setTodayOnly(false);
                }}
              />
            </div>
            {(todayOnly || dateFrom || dateTo) && (
              <button
                type="button"
                className="desk-pill-tab"
                onClick={() => {
                  setTodayOnly(false);
                  setDateFrom('');
                  setDateTo('');
                }}
                style={{ fontSize: 12, padding: '6px 10px' }}
              >
                Clear Dates
              </button>
            )}
          </div>
          {activeSubTab === 'announcements' && (
            <select
              aria-label="Filter by audience"
              className="desk-form-select"
              style={{ width: 185 }}
              value={audienceFilter}
              onChange={(e) => setAudienceFilter(e.target.value)}
            >
              <option value="ALL_AUDIENCES">All Audiences</option>
              <option value="ALL">All Studio &amp; Clients</option>
              <option value="STAFF">Studio Staff Only</option>
              <option value="CLIENT_LEADERS">Client Leaders</option>
              <option value="CLIENT_VIEWERS">Client Viewers</option>
              <option value="AGENCIES">Agencies</option>
            </select>
          )}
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
              className="desk-inline-search"
              style={{ paddingLeft: 32 }}
              placeholder={
                activeSubTab === 'announcements'
                  ? 'Search announcements...'
                  : 'Search policies...'
              }
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
            />
          </div>
        </div>

        <div className="desk-tabs-group" style={{ flexWrap: 'wrap' }}>
          {activeSubTab === 'announcements' && (
            <div className="desk-pill-tabs">
              <button
                type="button"
                className={`desk-pill-tab ${announcementStatusTab === 'PUBLISHED' ? 'active' : ''}`}
                onClick={() => setAnnouncementStatusTab('PUBLISHED')}
              >
                Published
              </button>
              {isAdmin && (
                <button
                  type="button"
                  className={`desk-pill-tab ${announcementStatusTab === 'WITHDRAWN' ? 'active' : ''}`}
                  onClick={() => setAnnouncementStatusTab('WITHDRAWN')}
                >
                  Withdrawn ({metrics.withdrawnAnnouncements})
                </button>
              )}
              <button
                type="button"
                className={`desk-pill-tab ${announcementStatusTab === 'ALL' ? 'active' : ''}`}
                onClick={() => setAnnouncementStatusTab('ALL')}
              >
                All notices
              </button>
            </div>
          )}

          {activeSubTab === 'policies' && (
            <div className="desk-pill-tabs">
              <button
                type="button"
                className={`desk-pill-tab ${policyStatusTab === 'PENDING' ? 'active' : ''}`}
                onClick={() => setPolicyStatusTab('PENDING')}
              >
                Pending ({metrics.pendingAck})
              </button>
              <button
                type="button"
                className={`desk-pill-tab ${policyStatusTab === 'ACKNOWLEDGED' ? 'active' : ''}`}
                onClick={() => setPolicyStatusTab('ACKNOWLEDGED')}
              >
                Acknowledged ({metrics.acknowledged})
              </button>
              {isAdmin && (
                <button
                  type="button"
                  className={`desk-pill-tab ${policyStatusTab === 'WITHDRAWN' ? 'active' : ''}`}
                  onClick={() => setPolicyStatusTab('WITHDRAWN')}
                >
                  Withdrawn ({metrics.withdrawnPolicies})
                </button>
              )}
              <button
                type="button"
                className={`desk-pill-tab ${policyStatusTab === 'ALL' ? 'active' : ''}`}
                onClick={() => setPolicyStatusTab('ALL')}
              >
                All
              </button>
            </div>
          )}
        </div>
      </div>

      {/* ANNOUNCEMENTS LIST (Figma 867:12243) */}
      {activeSubTab === 'announcements' && (
        <>
          {isLoading && filteredAnnouncements.length === 0 ? (
            <div className="desk-empty-card">Loading studio announcements...</div>
          ) : filteredAnnouncements.length === 0 ? (
            <div className="desk-empty-card">
              <Bell size={28} style={{ color: 'var(--desk-gold)', marginBottom: 8 }} />
              <div style={{ fontWeight: 700, fontSize: 16, marginBottom: 4 }}>
                No announcements found
              </div>
              <p style={{ margin: '0 0 14px', fontSize: 13, color: 'var(--desk-text-secondary)' }}>
                Studio updates, holidays, and team circulars from A&amp;F Design will appear here.
              </p>
              {isAdmin && (
                <button
                  type="button"
                  className="desk-btn desk-btn-primary"
                  onClick={openCreateAnnouncement}
                >
                  <Plus size={15} />
                  <span>Create announcement</span>
                </button>
              )}
            </div>
          ) : (
            <div className="desk-list-stack">
              {filteredAnnouncements.map((item) => {
                const attachments = normalizeStoredAttachments(item.attachments);
                return (
                  <div
                    key={item.id}
                    className="desk-list-row-card"
                    style={{
                      opacity: item.isWithdrawn ? 0.65 : 1,
                      padding: 24,
                      alignItems: 'flex-start',
                      gap: 14,
                    }}
                  >
                    <div
                      className="desk-soft-icon-box"
                      style={{ width: 48, height: 48, borderRadius: 8, flexShrink: 0 }}
                    >
                      <Bell size={22} />
                    </div>

                    <div style={{ flex: 1, minWidth: 0 }}>
                      <div
                        style={{
                          display: 'flex',
                          alignItems: 'flex-start',
                          justifyContent: 'space-between',
                          gap: 12,
                        }}
                      >
                        <div style={{ minWidth: 0 }}>
                          <h3
                            style={{
                              margin: '0 0 6px',
                              fontSize: 18,
                              fontWeight: 600,
                              color: 'var(--desk-text-primary)',
                            }}
                          >
                            {item.title}
                          </h3>
                          {item.body && (
                            <p
                              style={{
                                margin: 0,
                                fontSize: 14,
                                lineHeight: 1.5,
                                color: 'var(--desk-text-secondary)',
                                whiteSpace: 'pre-wrap',
                              }}
                            >
                              <RichLinkText text={item.body} onOpenDeepLink={onOpenDeepLink} />
                            </p>
                          )}
                        </div>
                        <div style={{ display: 'flex', gap: 6, flexShrink: 0, alignItems: 'center', flexWrap: 'wrap', justifyContent: 'flex-end' }}>
                          {(() => {
                            const projectPills = getAnnouncementProjectPills(item);
                            if (projectPills.length === 0) {
                              return <span className="desk-pill neutral">Studio-Wide</span>;
                            }
                            return projectPills.map((proj) => (
                              <span
                                key={proj.id}
                                className="desk-pill gold"
                                title={proj.name ? `${proj.code} — ${proj.name}` : proj.code}
                              >
                                {proj.code}
                              </span>
                            ));
                          })()}
                          <span className={`desk-pill ${getAudiencePillClass(item.audience)}`}>
                            <Users size={11} /> {formatAudiencesLabel(item.audience, item.audiences)}
                          </span>
                          <span className={`desk-pill ${item.isWithdrawn ? 'red' : 'green'}`}>
                            {item.isWithdrawn ? 'Withdrawn' : 'Published'}
                          </span>
                        </div>
                      </div>

                      {attachments.length > 0 && renderAttachments(item.attachments)}

                      <div
                        style={{
                          display: 'flex',
                          flexWrap: 'wrap',
                          alignItems: 'center',
                          justifyContent: 'space-between',
                          gap: 12,
                          marginTop: 14,
                          paddingTop: 12,
                          borderTop: '1px solid var(--desk-border-subtle)',
                        }}
                      >
                        <div
                          style={{
                            display: 'flex',
                            gap: 16,
                            fontSize: 12,
                            color: 'var(--desk-text-muted)',
                          }}
                        >
                          <span>
                            Posted by {item.publisherName} · {formatAudiencesLabel(item.audience, item.audiences)}
                          </span>
                          <span>{formatDisplayDateTime(item.createdAt)}</span>
                        </div>

                        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                          <button
                            type="button"
                            className="desk-btn desk-btn-sm desk-btn-secondary"
                            onClick={() => setViewingAnnouncement(item)}
                          >
                            <span>View notice</span>
                            <ArrowRight size={13} />
                          </button>
                          {isAdmin && !item.isWithdrawn && (
                            <>
                              <button
                                type="button"
                                className="desk-btn desk-btn-sm desk-btn-secondary"
                                onClick={() => openEditAnnouncement(item)}
                              >
                                <Edit3 size={13} />
                                <span>Edit</span>
                              </button>
                              <button
                                type="button"
                                className="desk-btn desk-btn-sm desk-btn-danger-outline"
                                onClick={() =>
                                  setWithdrawTarget({
                                    kind: 'announcement',
                                    id: item.id,
                                    title: item.title,
                                  })
                                }
                              >
                                <EyeOff size={13} />
                                <span>Withdraw</span>
                              </button>
                            </>
                          )}
                          {isAdmin && (
                            <button
                              type="button"
                              className="desk-btn desk-btn-sm desk-btn-danger-outline"
                              onClick={() => void handleDeleteAnnouncement(item)}
                              title="Delete announcement"
                            >
                              <Trash2 size={13} />
                              <span>Delete</span>
                            </button>
                          )}
                        </div>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </>
      )}

      {/* POLICIES TABLE (Figma 934:50043) */}
      {activeSubTab === 'policies' && (
        <>
          {isLoading && filteredPolicies.length === 0 ? (
            <div className="desk-empty-card">Loading studio policies...</div>
          ) : filteredPolicies.length === 0 ? (
            <div className="desk-empty-card">
              <FileText size={28} style={{ color: 'var(--desk-gold)', marginBottom: 8 }} />
              <div style={{ fontWeight: 700, fontSize: 16, marginBottom: 4 }}>
                No studio policies found
              </div>
              <p style={{ margin: '0 0 14px', fontSize: 13, color: 'var(--desk-text-secondary)' }}>
                Add studio drawing standards, site safety handbooks, or compliance policies.
              </p>
              {isAdmin && (
                <button
                  type="button"
                  className="desk-btn desk-btn-primary"
                  onClick={openCreatePolicy}
                >
                  <Plus size={15} />
                  <span>Add Policy</span>
                </button>
              )}
            </div>
          ) : (
            <div className="desk-table-card">
              <div className="desk-table-scroll">
                <table className="desk-data-table">
                  <thead>
                    <tr>
                      <th>Policy</th>
                      <th>Audience</th>
                      <th>Published Date</th>
                      <th>Attachments</th>
                      <th>Status</th>
                      <th style={{ textAlign: 'right' }}>Actions</th>
                    </tr>
                  </thead>
                  <tbody>
                    {paginatedPolicies.map((pol) => {
                      const attachments = normalizeStoredAttachments(pol.attachments);
                      return (
                        <tr key={pol.id} style={{ opacity: pol.isWithdrawn ? 0.65 : 1 }}>
                          <td>
                            <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
                              <div
                                className="desk-soft-icon-box"
                                style={{ width: 40, height: 40, borderRadius: 10, flexShrink: 0 }}
                              >
                                <FileText size={18} />
                              </div>
                              <div style={{ minWidth: 0 }}>
                                <div
                                  style={{
                                    fontWeight: 600,
                                    fontSize: 14.5,
                                    color: 'var(--desk-text-primary)',
                                  }}
                                >
                                  {pol.title}
                                </div>
                                {pol.content && (
                                  <div
                                    style={{
                                      fontSize: 12,
                                      color: 'var(--desk-text-secondary)',
                                      maxWidth: 460,
                                      overflow: 'hidden',
                                      textOverflow: 'ellipsis',
                                      whiteSpace: 'nowrap',
                                    }}
                                  >
                                    <RichLinkText text={pol.content} onOpenDeepLink={onOpenDeepLink} />
                                  </div>
                                )}
                              </div>
                            </div>
                          </td>
                          <td>
                            <span className="desk-pill gold">All</span>
                          </td>
                          <td>
                            <div
                              style={{
                                display: 'inline-flex',
                                alignItems: 'center',
                                gap: 6,
                                fontSize: 13.5,
                                fontWeight: 500,
                              }}
                            >
                              <Calendar size={15} style={{ color: 'var(--desk-text-muted)' }} />
                              <span>{formatDisplayDate(pol.createdAt)}</span>
                            </div>
                          </td>
                          <td>
                            {attachments.length > 0 ? (
                              <button
                                type="button"
                                onClick={() => {
                                  if (attachments.length === 1) {
                                    void handleOpenOrDownloadAttachment(attachments[0], false);
                                  } else {
                                    setViewingPolicy(pol);
                                  }
                                }}
                                style={{
                                  display: 'inline-flex',
                                  alignItems: 'center',
                                  gap: 6,
                                  fontSize: 13.5,
                                  fontWeight: 500,
                                  color: 'var(--desk-gold-dark)',
                                  background: 'transparent',
                                  border: 'none',
                                  padding: 0,
                                  cursor: 'pointer',
                                }}
                              >
                                <Paperclip size={14} />
                                <span>
                                  {attachments.length}{' '}
                                  {attachments.length === 1 ? 'File' : 'Files'}
                                </span>
                              </button>
                            ) : (
                              <span style={{ fontSize: 13, color: 'var(--desk-text-muted)' }}>
                                None
                              </span>
                            )}
                          </td>
                          <td>
                            <div style={{ display: 'flex', flexDirection: 'column', gap: 4, alignItems: 'flex-start' }}>
                              <span className={`desk-pill ${pol.isWithdrawn ? 'red' : 'green'}`}>
                                {pol.isWithdrawn ? 'Withdrawn' : 'Published'}
                              </span>
                              {!pol.isWithdrawn && (
                                <span
                                  className={`desk-pill ${pol.isAcknowledged ? 'green' : 'amber'}`}
                                >
                                  {pol.isAcknowledged ? 'Acknowledged' : 'Action Required'}
                                </span>
                              )}
                            </div>
                          </td>
                          <td>
                            <div
                              style={{
                                display: 'flex',
                                gap: 6,
                                justifyContent: 'flex-end',
                                alignItems: 'center',
                              }}
                            >
                              {!pol.isWithdrawn && !pol.isAcknowledged && (
                                <button
                                  type="button"
                                  className="desk-btn desk-btn-sm desk-btn-primary"
                                  disabled={submitting}
                                  onClick={() => void handleAcknowledgePolicy(pol)}
                                >
                                  <CheckCircle size={13} />
                                  <span>Acknowledge</span>
                                </button>
                              )}
                              <button
                                type="button"
                                className="desk-btn desk-btn-sm desk-btn-secondary"
                                onClick={() => setViewingPolicy(pol)}
                              >
                                View
                              </button>
                              {isAdmin && !pol.isWithdrawn && (
                                <>
                                  <button
                                    type="button"
                                    className="desk-btn desk-btn-sm desk-btn-secondary"
                                    onClick={() => openEditPolicy(pol)}
                                    aria-label="Edit policy"
                                  >
                                    <Edit3 size={13} />
                                  </button>
                                  <button
                                    type="button"
                                    className="desk-btn desk-btn-sm desk-btn-danger-outline"
                                    onClick={() =>
                                      setWithdrawTarget({
                                        kind: 'policy',
                                        id: pol.id,
                                        title: pol.title,
                                      })
                                    }
                                    aria-label="Withdraw policy"
                                  >
                                    <EyeOff size={13} />
                                  </button>
                                </>
                              )}
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>

              <div
                className="desk-table-pagination"
                style={{ justifyContent: 'space-between', padding: '14px 24px' }}
              >
                <span style={{ fontSize: 13, color: 'var(--desk-text-secondary)' }}>
                  Showing {(safePolicyPage - 1) * PAGE_SIZE + 1}–
                  {Math.min(safePolicyPage * PAGE_SIZE, filteredPolicies.length)} of{' '}
                  {filteredPolicies.length} policies
                </span>
                <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                  <button
                    type="button"
                    className="desk-btn desk-btn-sm desk-btn-secondary"
                    disabled={safePolicyPage <= 1}
                    onClick={() => setPolicyPage((p) => Math.max(1, p - 1))}
                    aria-label="Previous page"
                  >
                    <ChevronLeft size={14} />
                  </button>
                  <span
                    style={{
                      padding: '4px 10px',
                      borderRadius: 6,
                      background: 'var(--desk-gold-soft)',
                      border: '1px solid var(--desk-gold)',
                      color: 'var(--desk-gold-dark)',
                      fontSize: 13,
                      fontWeight: 600,
                    }}
                  >
                    {safePolicyPage}
                  </span>
                  <button
                    type="button"
                    className="desk-btn desk-btn-sm desk-btn-secondary"
                    disabled={safePolicyPage >= policyTotalPages}
                    onClick={() => setPolicyPage((p) => Math.min(policyTotalPages, p + 1))}
                    aria-label="Next page"
                  >
                    <ChevronRight size={14} />
                  </button>
                </div>
              </div>
            </div>
          )}
        </>
      )}

      {/* View Announcement Detail Modal */}
      {viewingAnnouncement && (
        <div className="desk-modal-overlay">
          <div className="desk-modal-dialog" style={{ maxWidth: 540 }}>
            <div className="desk-modal-header">
              <h3 className="desk-modal-title">{viewingAnnouncement.title}</h3>
              <button
                type="button"
                className="desk-btn-close"
                onClick={() => setViewingAnnouncement(null)}
              >
                <X size={16} />
              </button>
            </div>
            <div className="desk-modal-body">
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, marginBottom: 12 }}>
                {(() => {
                  const projectPills = getAnnouncementProjectPills(viewingAnnouncement);
                  if (projectPills.length === 0) {
                    return <span className="desk-pill neutral">Studio-Wide</span>;
                  }
                  return projectPills.map((proj) => (
                    <span
                      key={proj.id}
                      className="desk-pill gold"
                      title={proj.name ? `${proj.code} — ${proj.name}` : proj.code}
                    >
                      {proj.code}
                    </span>
                  ));
                })()}
                <span className={`desk-pill ${getAudiencePillClass(viewingAnnouncement.audience)}`}>
                  <Users size={11} /> {formatAudiencesLabel(viewingAnnouncement.audience, viewingAnnouncement.audiences)}
                </span>
                <span className={`desk-pill ${viewingAnnouncement.isWithdrawn ? 'red' : 'green'}`}>
                  {viewingAnnouncement.isWithdrawn ? 'Withdrawn' : 'Published'}
                </span>
              </div>
              <p
                style={{
                  margin: '0 0 12px',
                  fontSize: 12,
                  color: 'var(--desk-text-muted)',
                }}
              >
                Posted by {viewingAnnouncement.publisherName} ·{' '}
                {formatDisplayDateTime(viewingAnnouncement.createdAt)}
              </p>
              <div
                style={{
                  fontSize: 14,
                  lineHeight: 1.6,
                  color: 'var(--desk-text-primary)',
                  whiteSpace: 'pre-wrap',
                }}
              >
                {viewingAnnouncement.body ? (
                  <RichLinkText
                    text={viewingAnnouncement.body}
                    onOpenDeepLink={(target, rawUrl) => {
                      setViewingAnnouncement(null);
                      onOpenDeepLink?.(target, rawUrl);
                    }}
                  />
                ) : (
                  'No additional details provided.'
                )}
              </div>
              {renderAttachments(viewingAnnouncement.attachments)}
            </div>
            <div className="desk-modal-footer">
              <button
                type="button"
                className="desk-btn desk-btn-secondary"
                onClick={() => setViewingAnnouncement(null)}
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}

      {/* View Policy Detail Modal */}
      {viewingPolicy && (
        <div className="desk-modal-overlay">
          <div className="desk-modal-dialog" style={{ maxWidth: 560 }}>
            <div className="desk-modal-header">
              <h3 className="desk-modal-title">{viewingPolicy.title}</h3>
              <button
                type="button"
                className="desk-btn-close"
                onClick={() => setViewingPolicy(null)}
              >
                <X size={16} />
              </button>
            </div>
            <div className="desk-modal-body">
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, marginBottom: 12 }}>
                <span className={`desk-pill ${viewingPolicy.isWithdrawn ? 'red' : 'green'}`}>
                  {viewingPolicy.isWithdrawn ? 'Withdrawn' : 'Published'}
                </span>
                {!viewingPolicy.isWithdrawn && (
                  <span className={`desk-pill ${viewingPolicy.isAcknowledged ? 'green' : 'amber'}`}>
                    {viewingPolicy.isAcknowledged ? 'Acknowledged' : 'Action Required'}
                  </span>
                )}
              </div>
              <p style={{ margin: '0 0 12px', fontSize: 12, color: 'var(--desk-text-muted)' }}>
                Published {formatDisplayDate(viewingPolicy.createdAt)} · By{' '}
                {viewingPolicy.publisherName}
              </p>
              <div
                style={{
                  fontSize: 14,
                  lineHeight: 1.6,
                  color: 'var(--desk-text-primary)',
                  whiteSpace: 'pre-wrap',
                }}
              >
                {viewingPolicy.content ? (
                  <RichLinkText
                    text={viewingPolicy.content}
                    onOpenDeepLink={(target, rawUrl) => {
                      setViewingPolicy(null);
                      onOpenDeepLink?.(target, rawUrl);
                    }}
                  />
                ) : (
                  'No policy content provided.'
                )}
              </div>
              {renderAttachments(viewingPolicy.attachments)}
            </div>
            <div className="desk-modal-footer">
              <button
                type="button"
                className="desk-btn desk-btn-secondary"
                onClick={() => setViewingPolicy(null)}
              >
                Close
              </button>
              {!viewingPolicy.isWithdrawn && !viewingPolicy.isAcknowledged && (
                <button
                  type="button"
                  className="desk-btn desk-btn-primary"
                  disabled={submitting}
                  onClick={() => void handleAcknowledgePolicy(viewingPolicy)}
                >
                  <CheckCircle size={14} />
                  <span>{submitting ? 'Acknowledging...' : 'Acknowledge Policy'}</span>
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Announcement Create / Edit Modal */}
      {announcementModalMode && (
        <div className="desk-modal-overlay">
          <div className="desk-modal-dialog" style={{ maxWidth: 520 }}>
            <div className="desk-modal-header">
              <h3 className="desk-modal-title">
                {announcementModalMode === 'edit' ? 'Edit Announcement' : 'Create Announcement'}
              </h3>
              <button
                type="button"
                className="desk-btn-close"
                onClick={() => setAnnouncementModalMode(null)}
              >
                <X size={16} />
              </button>
            </div>
            <form onSubmit={handleSaveAnnouncement}>
              <div className="desk-modal-body">
                {banner?.type === 'error' && (
                  <div className="desk-alert desk-alert-error" style={{ marginBottom: 12 }}>
                    {banner.text}
                  </div>
                )}
                <div className="desk-form-group">
                  <label>Headline</label>
                  <input
                    type="text"
                    className="desk-form-input"
                    placeholder="e.g. Updated CAD Submission Cutoff for Weekly Reviews"
                    value={annTitle}
                    onChange={(e) => setAnnTitle(e.target.value)}
                    maxLength={140}
                    required
                  />
                </div>
                <div className="desk-form-group">
                  <label>Target Audience (Select one or more)</label>
                  <AudienceMultiSelect selected={annAudiences} onChange={setAnnAudiences} />
                </div>
                <div className="desk-form-group">
                  <label>Target Projects (Optional — leave empty for Studio-Wide)</label>
                  <MultiSelectDropdown
                    testId="ann-project-multiselect"
                    placeholder="All Projects (Studio-wide)"
                    searchPlaceholder="Search projects..."
                    emptyText="No projects available."
                    options={projects.map((p) => ({
                      value: p.id,
                      label: `${p.projectCode} — ${p.name}`,
                      subLabel: p.projectCode,
                    }))}
                    selectedValues={annProjectIds}
                    onChange={setAnnProjectIds}
                  />
                </div>
                <div className="desk-form-group">
                  <label>Announcement Details</label>
                  <textarea
                    className="desk-form-textarea"
                    rows={4}
                    placeholder="Write the full circular or notice..."
                    value={annBody}
                    onChange={(e) => setAnnBody(e.target.value)}
                    maxLength={2000}
                  />
                  {splitTextWithVaultLinks(annBody).some((s) => s.type === 'vault-link') && (
                    <div
                      data-testid="ann-deeplink-access-hint"
                      style={{
                        marginTop: 6,
                        fontSize: 11.5,
                        color: '#7B5427',
                        background: '#FAF4EC',
                        border: '1px solid #DFD2C0',
                        borderRadius: 8,
                        padding: '6px 10px',
                      }}
                    >
                      Project link detected: recipients who do not have access to the linked project will automatically be blocked when clicking the link.
                    </div>
                  )}
                </div>
                {renderAttachmentUploader(
                  annAttachments,
                  setAnnAttachments,
                  'desk-ann-attachment-upload',
                )}
              </div>
              <div className="desk-modal-footer">
                <button
                  type="button"
                  className="desk-btn desk-btn-secondary"
                  onClick={() => setAnnouncementModalMode(null)}
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="desk-btn desk-btn-primary"
                  disabled={submitting || uploadingAttachments}
                >
                  {submitting
                    ? 'Saving...'
                    : announcementModalMode === 'edit'
                      ? 'Save Changes'
                      : 'Publish'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Policy Create / Edit Modal */}
      {policyModalMode && (
        <div className="desk-modal-overlay">
          <div className="desk-modal-dialog" style={{ maxWidth: 520 }}>
            <div className="desk-modal-header">
              <h3 className="desk-modal-title">
                {policyModalMode === 'edit' ? 'Edit Studio Policy' : 'Add Studio Policy'}
              </h3>
              <button
                type="button"
                className="desk-btn-close"
                onClick={() => setPolicyModalMode(null)}
              >
                <X size={16} />
              </button>
            </div>
            <form onSubmit={handleSavePolicy}>
              <div className="desk-modal-body">
                {banner?.type === 'error' && (
                  <div className="desk-alert desk-alert-error" style={{ marginBottom: 12 }}>
                    {banner.text}
                  </div>
                )}
                <div className="desk-form-group">
                  <label>Policy Title</label>
                  <input
                    type="text"
                    className="desk-form-input"
                    placeholder="e.g. BIM Naming Standards & Drawing QA Policy"
                    value={polTitle}
                    onChange={(e) => setPolTitle(e.target.value)}
                    maxLength={140}
                    required
                  />
                </div>
                <div className="desk-form-group">
                  <label>Policy Content</label>
                  <textarea
                    className="desk-form-textarea"
                    rows={5}
                    placeholder="State official rules, workflows, and compliance expectations..."
                    value={polContent}
                    onChange={(e) => setPolContent(e.target.value)}
                    maxLength={2000}
                    required
                  />
                </div>
                {renderAttachmentUploader(
                  polAttachments,
                  setPolAttachments,
                  'desk-pol-attachment-upload',
                )}
              </div>
              <div className="desk-modal-footer">
                <button
                  type="button"
                  className="desk-btn desk-btn-secondary"
                  onClick={() => setPolicyModalMode(null)}
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="desk-btn desk-btn-primary"
                  disabled={submitting || uploadingAttachments}
                >
                  {submitting
                    ? 'Saving...'
                    : policyModalMode === 'edit'
                      ? 'Save Changes'
                      : 'Publish Policy'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Withdraw Confirmation Modal */}
      {withdrawTarget && (
        <div className="desk-modal-overlay">
          <div className="desk-modal-dialog" style={{ maxWidth: 420 }}>
            <div className="desk-modal-header">
              <h3 className="desk-modal-title">
                Withdraw {withdrawTarget.kind === 'announcement' ? 'Announcement' : 'Policy'}
              </h3>
              <button
                type="button"
                className="desk-btn-close"
                onClick={() => setWithdrawTarget(null)}
              >
                <X size={16} />
              </button>
            </div>
            <div className="desk-modal-body">
              <div style={{ display: 'flex', gap: 10, alignItems: 'flex-start' }}>
                <ShieldAlert size={20} style={{ color: 'var(--desk-danger)', flexShrink: 0 }} />
                <p style={{ margin: 0, fontSize: 13, color: 'var(--desk-text-secondary)' }}>
                  Withdraw <strong>{withdrawTarget.title}</strong>? Non-admin accounts will no
                  longer see it as active.
                </p>
              </div>
            </div>
            <div className="desk-modal-footer">
              <button
                type="button"
                className="desk-btn desk-btn-secondary"
                onClick={() => setWithdrawTarget(null)}
              >
                Cancel
              </button>
              <button
                type="button"
                className="desk-btn desk-btn-danger"
                disabled={submitting}
                onClick={() => void handleConfirmWithdraw()}
              >
                {submitting ? 'Withdrawing...' : 'Confirm Withdraw'}
              </button>
            </div>
          </div>
        </div>
      )}
      <ConfirmModal
        isOpen={Boolean(deleteAnnouncementTarget)}
        title="Delete Announcement"
        message={
          deleteAnnouncementTarget
            ? `Are you sure you want to permanently delete "${deleteAnnouncementTarget.title}"? This action cannot be undone.`
            : ''
        }
        confirmLabel="Delete Permanently"
        variant="danger"
        busy={submitting}
        onConfirm={() => void confirmDeleteAnnouncement()}
        onCancel={() => setDeleteAnnouncementTarget(null)}
      />
    </div>
  );
}
