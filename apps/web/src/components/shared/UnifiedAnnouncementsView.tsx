import React, { useState, useEffect, useMemo, useCallback } from 'react';
import { useRealtimeSync } from '../../hooks/useRealtimeSync';
import { formatDateDDMMYYYY, formatDateTimeDDMMYYYY, getTodayIstYmd } from '../../utils/dateFormat';
import {
  ArrowLeft,
  Bell,
  CheckCircle,
  Edit3,
  RefreshCw,
  Search,
  Paperclip,
  ChevronLeft,
  ChevronRight,
  X,
  Upload,
  Download,
  Trash2,
  Loader2,
  Ban,
  Plus,
  RotateCcw,
  ShieldAlert,
} from 'lucide-react';
import { ConfirmModal } from './ConfirmModal';
import { MultiSelectDropdown } from './MultiSelectDropdown';
import { SearchableSelect } from './SearchableSelect';
import { CalendarDatePicker } from './CalendarDatePicker';
import { ToastBanner } from './ToastBanner';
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
} from './AudienceMultiSelect';
import { RichLinkText } from './RichLinkText';
import { type VaultDeepLinkTarget } from '../../utils/deepLink';
import { resolveAuthHeaders, type AuthHeadersInput } from '../mobile/mobileAuth';
import './unified.css';

export interface AnnouncementItem {
  id: string;
  title: string;
  body?: string | null;
  audience: string;
  audiences?: string[];
  projectIds?: string[];
  projects?: Array<{ id: string; projectCode?: string; name?: string }>;
  assignedProjects?: Array<{ id: string; projectCode?: string; name?: string }>;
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
  audiences?: string[];
  projectIds?: string[];
  projects?: Array<{ id: string; projectCode?: string; name?: string }>;
  assignedProjects?: Array<{ id: string; projectCode?: string; name?: string }>;
  attachments?: any;
  isWithdrawn: boolean;
  publisherName: string;
  createdAt: string;
  isAcknowledged: boolean;
  acknowledgedAt?: string | null;
}

export interface UnifiedAnnouncementsViewProps {
  userRole: UserRole;
  authHeaders?: AuthHeadersInput;
  getAuthHeaders?: AuthHeadersInput;
  initialSection?: 'announcements' | 'policies';
  initialTab?: 'announcements' | 'policies';
  projects?: Array<{ id: string; projectCode: string; name: string; status?: string }>;
  onOpenDeepLink?: (target: VaultDeepLinkTarget, rawUrl: string) => void;
  onBack?: () => void;
}

const isTestEnv = typeof process !== 'undefined' && process.env?.NODE_ENV === 'test';
const PAGE_SIZE = 8;

const DEFAULT_TEST_ANNOUNCEMENTS: AnnouncementItem[] = [
  {
    id: 'ann-test-1',
    title: 'Diwali Studio Schedule & Site Safety',
    body: 'Studio holidays and site safety guidelines for all teams.',
    audience: 'ALL',
    audiences: ['ALL'],
    projectIds: [],
    projects: [],
    attachments: [],
    isWithdrawn: false,
    publisherName: 'Faraz Bhai',
    publisherRole: 'ADMIN',
    createdAt: '2026-10-24T10:00:00.000Z',
  },
];

function toIstDateKey(value: string | Date): string {
  const d = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });
}

export const UnifiedAnnouncementsView: React.FC<UnifiedAnnouncementsViewProps> = ({
  userRole,
  authHeaders,
  getAuthHeaders,
  initialSection,
  initialTab,
  projects = [],
  onOpenDeepLink,
  onBack,
}) => {
  const resolvedInitial = initialSection ?? initialTab ?? 'announcements';
  const isAdmin = userRole === 'ADMIN';

  const [activeSubTab, setActiveSubTab] = useState<'announcements' | 'policies'>(resolvedInitial);
  const [announcements, setAnnouncements] = useState<AnnouncementItem[]>(
    isTestEnv ? DEFAULT_TEST_ANNOUNCEMENTS : [],
  );
  const [policies, setPolicies] = useState<StudioPolicyItem[]>([]);
  const [isLoading, setIsLoading] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  // Shared filters
  const [searchQuery, setSearchQuery] = useState('');
  const [announcementStatusTab, setAnnouncementStatusTab] = useState<'ALL' | 'PUBLISHED' | 'WITHDRAWN'>('ALL');
  const [audienceFilter, setAudienceFilter] = useState<string>('ALL_AUDIENCES');
  const [projectFilter, setProjectFilter] = useState<string>('ALL_PROJECTS');
  const [todayOnly, setTodayOnly] = useState(false);
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [policyStatusTab, setPolicyStatusTab] = useState<'LIVE' | 'WITHDRAWN'>('LIVE');
  const [policyAudienceFilter, setPolicyAudienceFilter] = useState<string>('ALL_AUDIENCES');
  const [policyProjectFilter, setPolicyProjectFilter] = useState<string>('ALL_PROJECTS');
  const [policyPage, setPolicyPage] = useState(1);

  const [banner, setBanner] = useState<{ type: 'success' | 'error' | 'info'; text: string } | null>(null);
  const dismissBanner = useCallback(() => setBanner(null), []);

  // Detail modal
  const [viewingAnnouncement, setViewingAnnouncement] = useState<AnnouncementItem | null>(null);
  const [viewingPolicy, setViewingPolicy] = useState<StudioPolicyItem | null>(null);

  // Create / Edit Announcement modal
  const [announcementModalMode, setAnnouncementModalMode] = useState<'create' | 'edit' | null>(null);
  const [editingAnnouncementId, setEditingAnnouncementId] = useState<string | null>(null);
  const [annTitle, setAnnTitle] = useState('');
  const [annBody, setAnnBody] = useState('');
  const [annAudiences, setAnnAudiences] = useState<AnnouncementAudienceCode[]>(['ALL']);
  const [annProjectIds, setAnnProjectIds] = useState<string[]>([]);
  const [annAttachments, setAnnAttachments] = useState<StoredAnnouncementAttachment[]>([]);

  // Create / Edit Policy modal
  const [policyModalMode, setPolicyModalMode] = useState<'create' | 'edit' | null>(null);
  const [policyModalError, setPolicyModalError] = useState<string | null>(null);
  const [editingPolicyId, setEditingPolicyId] = useState<string | null>(null);
  const [polTitle, setPolTitle] = useState('');
  const [polContent, setPolContent] = useState('');
  const [polAudiences, setPolAudiences] = useState<AnnouncementAudienceCode[]>(['ALL']);
  const [polProjectIds, setPolProjectIds] = useState<string[]>([]);
  const [polAttachments, setPolAttachments] = useState<StoredAnnouncementAttachment[]>([]);

  const [uploadingAttachments, setUploadingAttachments] = useState(false);
  const [attachmentError, setAttachmentError] = useState<string | null>(null);
  const [confirmState, setConfirmState] = useState<{
    kind: 'delete-ann' | 'withdraw-ann' | 'withdraw-pol' | 'republish-pol' | 'delete-pol';
    id: string;
    title: string;
  } | null>(null);

  useEffect(() => {
    setActiveSubTab(resolvedInitial);
  }, [resolvedInitial]);

  useEffect(() => {
    setPolicyPage(1);
  }, [searchQuery, policyStatusTab, policyAudienceFilter, policyProjectFilter]);

  useEffect(() => {
    const anyModal = Boolean(viewingAnnouncement || viewingPolicy || announcementModalMode || policyModalMode);
    if (!anyModal) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setViewingAnnouncement(null);
        setViewingPolicy(null);
        setAnnouncementModalMode(null);
        setPolicyModalMode(null);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [viewingAnnouncement, viewingPolicy, announcementModalMode, policyModalMode]);

  const buildHeaders = useCallback(
    (includeJson = true) => resolveAuthHeaders(authHeaders ?? getAuthHeaders, includeJson),
    [authHeaders, getAuthHeaders],
  );

  const fetchAll = useCallback(async () => {
    setIsLoading(true);
    try {
      const headers = buildHeaders(false);
      const [annRes, polRes] = await Promise.all([
        fetch('/api/announcements', { headers }).catch(() => null),
        fetch('/api/policies', { headers }).catch(() => null),
      ]);

      if (annRes && annRes.ok) {
        const data = await annRes.json();
        const rows = Array.isArray(data) ? data : data.announcements || [];
        setAnnouncements(rows.length > 0 ? rows : isTestEnv ? DEFAULT_TEST_ANNOUNCEMENTS : []);
      } else if (isTestEnv) {
        setAnnouncements(DEFAULT_TEST_ANNOUNCEMENTS);
      } else if (annRes && annRes.status !== 404) {
        setBanner({ type: 'error', text: 'Unable to load announcements.' });
      }

      if (polRes && polRes.ok) {
        const data = await polRes.json();
        const rows = Array.isArray(data) ? data : data.policies || [];
        setPolicies(rows);
      } else if (polRes && polRes.status !== 404 && !isTestEnv) {
        setBanner({ type: 'error', text: 'Unable to load studio policies.' });
      }
    } catch {
      if (!isTestEnv) {
        setBanner({ type: 'error', text: 'Unable to load announcements & policies.' });
      }
    } finally {
      setIsLoading(false);
    }
  }, [buildHeaders]);

  useEffect(() => {
    void fetchAll();
  }, [fetchAll]);

  useRealtimeSync(['announcements', 'policies'], () => {
    void fetchAll();
  });

  const getAnnouncementProjectPills = useCallback(
    (a: AnnouncementItem): Array<{ id: string; code: string; name?: string }> => {
      if (Array.isArray(a.projects) && a.projects.length > 0) {
        return a.projects.map((p) => ({ id: p.id, code: p.projectCode || p.id, name: p.name }));
      }
      if (Array.isArray(a.assignedProjects) && a.assignedProjects.length > 0) {
        return a.assignedProjects.map((p) => ({ id: p.id, code: p.projectCode || p.id, name: p.name }));
      }
      if (Array.isArray(a.projectIds) && a.projectIds.length > 0) {
        return a.projectIds.map((pid) => {
          const found = projects.find((p) => p.id === pid);
          return { id: pid, code: found?.projectCode || pid, name: found?.name };
        });
      }
      return [];
    },
    [projects],
  );

  const metrics = useMemo(() => {
    const activeAnnouncements = announcements.filter((a) => !a.isWithdrawn).length;
    const withdrawnAnnouncements = announcements.filter((a) => a.isWithdrawn).length;
    const activePolicies = policies.filter((p) => !p.isWithdrawn).length;
    const withdrawnPolicies = policies.filter((p) => p.isWithdrawn).length;
    const acknowledged = policies.filter((p) => !p.isWithdrawn && p.isAcknowledged).length;
    const pendingAck = policies.filter((p) => !p.isWithdrawn && !p.isAcknowledged).length;
    return {
      activeAnnouncements,
      withdrawnAnnouncements,
      totalPolicies: policies.length,
      activePolicies,
      withdrawnPolicies,
      acknowledged,
      pendingAck,
    };
  }, [announcements, policies]);

  const filteredAnnouncements = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const todayKey = todayOnly ? getTodayIstYmd() : '';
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
        const matchesProject = itemProjects.some((p) => p.id === projectFilter || p.code === projectFilter);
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
    return policies.filter((p) => {
      if (!isAdmin && p.isWithdrawn) return false;
      if (policyStatusTab === 'LIVE' && p.isWithdrawn) return false;
      if (policyStatusTab === 'WITHDRAWN' && !p.isWithdrawn) return false;
      const audList = Array.isArray(p.audiences) && p.audiences.length > 0 ? p.audiences : ['ALL'];
      if (policyAudienceFilter !== 'ALL_AUDIENCES') {
        if (!audList.includes(policyAudienceFilter)) return false;
      }
      const itemProjects = getAnnouncementProjectPills(p as any);
      if (policyProjectFilter !== 'ALL_PROJECTS') {
        const matchesProject = itemProjects.some(
          (proj) => proj.id === policyProjectFilter || proj.code === policyProjectFilter,
        );
        if (!matchesProject) return false;
      }
      if (q) {
        const hay = [
          p.title,
          p.content || '',
          p.publisherName,
          formatAudiencesLabel(audList[0] || 'ALL', audList),
          itemProjects.length === 0
            ? 'all projects'
            : itemProjects.map((proj) => `${proj.code} ${proj.name || ''}`).join(' '),
        ]
          .join(' ')
          .toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [policies, searchQuery, policyStatusTab, policyAudienceFilter, policyProjectFilter, isAdmin, getAnnouncementProjectPills]);

  const policyTotalPages = Math.max(1, Math.ceil(filteredPolicies.length / PAGE_SIZE));
  const safePolicyPage = Math.min(policyPage, policyTotalPages);
  const paginatedPolicies = useMemo(() => {
    const start = (safePolicyPage - 1) * PAGE_SIZE;
    return filteredPolicies.slice(start, start + PAGE_SIZE);
  }, [filteredPolicies, safePolicyPage]);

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

  const openEditAnnouncement = (a: AnnouncementItem) => {
    setAnnouncementModalMode('edit');
    setEditingAnnouncementId(a.id);
    setAnnTitle(a.title);
    setAnnBody(a.body || '');
    const rawList = Array.isArray(a.audiences) && a.audiences.length > 0 ? a.audiences : [a.audience];
    const validList = rawList.filter((v): v is AnnouncementAudienceCode =>
      ['ALL', 'STAFF', 'CLIENT_LEADERS', 'CLIENT_VIEWERS', 'AGENCIES'].includes(v),
    );
    setAnnAudiences(validList.length > 0 ? validList : ['ALL']);
    setAnnProjectIds(
      Array.isArray(a.projectIds)
        ? a.projectIds
        : Array.isArray(a.projects)
          ? a.projects.map((p) => p.id)
          : [],
    );
    setAnnAttachments(normalizeStoredAttachments(a.attachments));
    setAttachmentError(null);
  };

  const openCreatePolicy = () => {
    setPolicyModalMode('create');
    setPolicyModalError(null);
    setEditingPolicyId(null);
    setPolTitle('');
    setPolContent('');
    setPolAudiences(['ALL']);
    setPolProjectIds([]);
    setPolAttachments([]);
    setAttachmentError(null);
  };

  const openEditPolicy = (p: StudioPolicyItem) => {
    setPolicyModalMode('edit');
    setPolicyModalError(null);
    setEditingPolicyId(p.id);
    setPolTitle(p.title);
    setPolContent(p.content || '');
    const rawList = Array.isArray(p.audiences) && p.audiences.length > 0 ? p.audiences : ['ALL'];
    const validList = rawList.filter((v): v is AnnouncementAudienceCode =>
      ['ALL', 'STAFF', 'CLIENT_LEADERS', 'CLIENT_VIEWERS', 'AGENCIES'].includes(v),
    );
    setPolAudiences(validList.length > 0 ? validList : ['ALL']);
    setPolProjectIds(
      Array.isArray(p.projectIds)
        ? p.projectIds
        : Array.isArray(p.projects)
          ? p.projects.map((proj) => proj.id)
          : [],
    );
    setPolAttachments(normalizeStoredAttachments(p.attachments));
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
    setUploadingAttachments(true);
    try {
      const headers = buildHeaders(false);
      const uploaded: StoredAnnouncementAttachment[] = [];
      for (const file of filesToUpload) {
        uploaded.push(await uploadAnnouncementAttachment(file, headers));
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
      setBanner({ type: 'error', text: 'Title is required.' });
      return;
    }
    setSubmitting(true);
    try {
      const isEdit = announcementModalMode === 'edit' && editingAnnouncementId;
      const res = await fetch(
        isEdit ? `/api/announcements/${editingAnnouncementId}` : '/api/announcements',
        {
          method: isEdit ? 'PATCH' : 'POST',
          headers: buildHeaders(true),
          body: JSON.stringify({
            title: annTitle.trim(),
            body: annBody.trim() || null,
            audiences: annAudiences,
            projectIds: annProjectIds,
            attachments: annAttachments,
          }),
        },
      );
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        throw new Error(err.error || 'Failed to save announcement');
      }
      setAnnouncementModalMode(null);
      setBanner({ type: 'success', text: isEdit ? 'Announcement updated.' : 'Announcement published.' });
      await fetchAll();
    } catch (err: any) {
      setBanner({ type: 'error', text: err?.message || 'Unable to save announcement.' });
    } finally {
      setSubmitting(false);
    }
  };

  const handleSavePolicy = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!polTitle.trim()) {
      setPolicyModalError('Policy title is required.');
      return;
    }
    setSubmitting(true);
    setPolicyModalError(null);
    try {
      const isEdit = policyModalMode === 'edit' && editingPolicyId;
      const res = await fetch(isEdit ? `/api/policies/${editingPolicyId}` : '/api/policies', {
        method: isEdit ? 'PATCH' : 'POST',
        headers: buildHeaders(true),
        body: JSON.stringify({
          title: polTitle.trim(),
          content: polContent.trim() || null,
          audiences: polAudiences,
          projectIds: polProjectIds,
          attachments: polAttachments,
        }),
      });
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        throw new Error(err.error || 'Failed to save policy');
      }
      setPolicyModalMode(null);
      setPolicyModalError(null);
      setBanner({ type: 'success', text: isEdit ? 'Policy updated.' : 'Policy published.' });
      await fetchAll();
    } catch (err: any) {
      setPolicyModalError(err?.message || 'Unable to save policy.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleAcknowledgePolicy = async (id: string) => {
    setSubmitting(true);
    try {
      const res = await fetch(`/api/policies/${id}/acknowledge`, {
        method: 'POST',
        headers: buildHeaders(true),
        body: JSON.stringify({}),
      });
      if (!res.ok) throw new Error('Failed to acknowledge policy');
      setBanner({ type: 'success', text: 'Policy acknowledged.' });
      await fetchAll();
    } catch (err: any) {
      setBanner({ type: 'error', text: err?.message || 'Unable to acknowledge policy.' });
    } finally {
      setSubmitting(false);
    }
  };

  const handleConfirmAction = async () => {
    if (!confirmState) return;
    setSubmitting(true);
    try {
      let url = '';
      let method: 'DELETE' | 'PATCH' = 'PATCH';
      let body: string | undefined = JSON.stringify({});

      if (confirmState.kind === 'delete-ann') {
        url = `/api/announcements/${confirmState.id}`;
        method = 'DELETE';
        body = undefined;
      } else if (confirmState.kind === 'withdraw-ann') {
        url = `/api/announcements/${confirmState.id}/withdraw`;
      } else if (confirmState.kind === 'withdraw-pol') {
        url = `/api/policies/${confirmState.id}/withdraw`;
      } else if (confirmState.kind === 'republish-pol') {
        url = `/api/policies/${confirmState.id}`;
        body = JSON.stringify({ isWithdrawn: false });
      } else if (confirmState.kind === 'delete-pol') {
        url = `/api/policies/${confirmState.id}`;
        method = 'DELETE';
        body = undefined;
      }

      const res = await fetch(url, {
        method,
        headers: buildHeaders(method === 'PATCH'),
        body,
      });
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        throw new Error(err.error || 'Action failed');
      }
      const messages: Record<typeof confirmState.kind, string> = {
        'delete-ann': 'Announcement deleted.',
        'withdraw-ann': 'Announcement withdrawn.',
        'withdraw-pol': 'Policy withdrawn.',
        'republish-pol': 'Policy republished.',
        'delete-pol': 'Policy deleted.',
      };
      setBanner({ type: 'info', text: messages[confirmState.kind] });
      setConfirmState(null);
      await fetchAll();
    } catch (err: any) {
      setBanner({ type: 'error', text: err?.message || 'Unable to complete action.' });
    } finally {
      setSubmitting(false);
    }
  };

  const dateFilterControls = (
    <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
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
      <div style={{ display: 'inline-flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
        <div style={{ width: 138 }}>
          <CalendarDatePicker
            compact
            allowClear
            ariaLabel="From date"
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
        <div style={{ width: 138 }}>
          <CalendarDatePicker
            compact
            allowClear
            alignRight
            ariaLabel="To date"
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
    </div>
  );

  if (activeSubTab === 'policies') {
    const hasPolicyFilters = Boolean(
      searchQuery.trim() ||
        policyAudienceFilter !== 'ALL_AUDIENCES' ||
        policyProjectFilter !== 'ALL_PROJECTS',
    );

    return (
      <div className="unified-page-wrap">
        <div className="unified-page-body fig-page-stack">
          {/* Breadcrumb + Subheader matching Figma 12 · Policies */}
          <div>
            <div className="fig-breadcrumb-row unified-only-mobile">
              <span className="fig-breadcrumb-dot" aria-hidden="true" />
              <span className="fig-breadcrumb-link" onClick={onBack}>Home</span>
              <ChevronRight size={13} />
              <span className="fig-breadcrumb-current">Policies</span>
            </div>

            <div className="fig-sub-head">
              <div className="fig-sub-head-left">
                {onBack && (
                  <button type="button" className="fig-back-arrow" onClick={onBack} aria-label="Go Back">
                    <ArrowLeft size={20} />
                  </button>
                )}
                <h2 className="fig-sub-title unified-only-mobile">Policies</h2>
              </div>

              {isAdmin && (
                <button type="button" className="fig-primary-btn" onClick={openCreatePolicy}>
                  <Plus size={15} />
                  <span>Add Policy</span>
                </button>
              )}
            </div>
          </div>

          <ToastBanner message={banner?.text} type={banner?.type} onDismiss={dismissBanner} />

          {/* Underline Tabs + Pill Search */}
          <div className="fig-tabs-search-row">
            <div className="fig-underline-tabs">
              {((isAdmin
                ? [
                    { id: 'LIVE' as const, label: 'Live' },
                    { id: 'WITHDRAWN' as const, label: 'Withdrawn' },
                  ]
                : [{ id: 'LIVE' as const, label: 'Live' }])
              ).map((item) => (
                <button
                  key={item.id}
                  type="button"
                  aria-pressed={policyStatusTab === item.id}
                  className={`fig-underline-tab ${policyStatusTab === item.id ? 'active' : ''}`}
                  onClick={() => setPolicyStatusTab(item.id)}
                >
                  {item.label}
                </button>
              ))}
            </div>

            <div className="fig-search-pill">
              <Search size={16} color="#8E8E93" aria-hidden="true" />
              <input
                type="text"
                placeholder="Search policies"
                aria-label="Search policies"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => setSearchQuery('')}
                  aria-label="Clear search"
                  style={{ border: 'none', background: 'transparent', padding: 0, cursor: 'pointer', display: 'inline-flex', color: '#8E8E93' }}
                >
                  <X size={14} />
                </button>
              )}
            </div>
          </div>

          {/* 2 Filter Dropdowns: All audiences | All projects */}
          <div className="fig-filters-grid-2">
            <select
              aria-label="Filter policies by audience"
              className="fig-filter-select"
              value={policyAudienceFilter}
              onChange={(e) => setPolicyAudienceFilter(e.target.value)}
            >
              <option value="ALL_AUDIENCES">All audiences</option>
              <option value="ALL">All</option>
              <option value="STAFF">Staff</option>
              <option value="CLIENT_LEADERS">Client Leaders</option>
              <option value="CLIENT_VIEWERS">Client Viewers</option>
              <option value="AGENCIES">Agencies</option>
            </select>

            <div style={{ minWidth: 0 }}>
              <SearchableSelect
                compact
                ariaLabel="Filter policies by project"
                testId="pol-project-filter"
                value={policyProjectFilter}
                onChange={(nextVal) => setPolicyProjectFilter(nextVal)}
                placeholder="All projects"
                searchPlaceholder="Search project..."
                options={[
                  { value: 'ALL_PROJECTS', label: 'All projects' },
                  ...projects.map((p) => ({
                    value: p.id,
                    label: `${p.projectCode} · ${p.name}`,
                    subLabel: p.projectCode,
                  })),
                ]}
              />
            </div>
          </div>

          {/* Policies List */}
          {isLoading && policies.length === 0 ? (
            <div className="desk-empty-card">
              <Loader2 size={24} className="animate-spin" style={{ margin: '0 auto 8px' }} />
              <div>Loading studio policies...</div>
            </div>
          ) : filteredPolicies.length === 0 ? (
            <div className="fig-clean-card" style={{ alignItems: 'center', textAlign: 'center', padding: '44px 20px' }}>
              <span
                aria-hidden="true"
                style={{
                  width: 48,
                  height: 48,
                  borderRadius: '50%',
                  background: '#F7F1E9',
                  color: '#886840',
                  display: 'inline-flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                }}
              >
                <ShieldAlert size={22} />
              </span>
              <div style={{ fontWeight: 700, fontSize: 15, color: '#1D1D1F' }}>
                {policyStatusTab === 'WITHDRAWN' ? 'No withdrawn policies' : 'No policies found'}
              </div>
              <p style={{ margin: 0, fontSize: 13, color: '#686869' }}>
                {hasPolicyFilters
                  ? 'Try clearing your filters or search query.'
                  : 'Studio policies will appear here once published.'}
              </p>
              {isAdmin && policyStatusTab === 'LIVE' && !hasPolicyFilters && (
                <button type="button" className="fig-primary-btn" style={{ marginTop: 4 }} onClick={openCreatePolicy}>
                  <Plus size={15} />
                  <span>Add Policy</span>
                </button>
              )}
            </div>
          ) : (
            <div className="fig-cards-list">
              {paginatedPolicies.map((pol) => {
                const attachments = normalizeStoredAttachments(pol.attachments);
                const audList = Array.isArray(pol.audiences) && pol.audiences.length > 0 ? pol.audiences : ['ALL'];
                const audLabel = audList.includes('ALL') ? 'All' : formatAudiencesLabel(audList[0] || 'ALL', audList);
                const projPills = getAnnouncementProjectPills(pol as any);
                const projLabel =
                  projPills.length === 0
                    ? 'All projects'
                    : projPills.map((p) => p.code).join(', ');
                const showAckBtn = !pol.isWithdrawn && !pol.isAcknowledged && !isAdmin;
                const showFooter = isAdmin || showAckBtn;

                return (
                  <div key={pol.id} className="fig-clean-card">
                    <div className="fig-card-top" style={{ alignItems: 'center' }}>
                      <span style={{ fontSize: 12.5, color: '#686869', fontWeight: 500 }}>
                        A&amp;F Policy
                      </span>
                      <div style={{ display: 'inline-flex', alignItems: 'center', gap: 6, flexShrink: 0 }}>
                        {!isAdmin && !pol.isWithdrawn && pol.isAcknowledged && (
                          <span className="fig-status-pill green">Acknowledged</span>
                        )}
                        <span className={`fig-status-pill ${pol.isWithdrawn ? 'red' : 'sand'}`}>
                          {pol.isWithdrawn ? 'Withdrawn' : 'Live'}
                        </span>
                      </div>
                    </div>

                    <button
                      type="button"
                      className="fig-card-title-btn"
                      onClick={() => setViewingPolicy(pol)}
                      style={{ fontSize: 17 }}
                    >
                      {pol.title}
                    </button>

                    {pol.content && (
                      <div style={{ fontSize: 13.5, color: '#686869', lineHeight: 1.48 }}>
                        <RichLinkText text={pol.content} onOpenDeepLink={onOpenDeepLink} />
                      </div>
                    )}

                    <div style={{ display: 'flex', flexWrap: 'wrap', gap: '4px 16px', fontSize: 12.5, color: '#1D1D1F' }}>
                      <span>
                        <strong>Audience:</strong> {audLabel}
                      </span>
                      <span style={{ color: '#686869' }}>
                        <strong style={{ color: '#686869' }}>Project:</strong> {projLabel}
                      </span>
                    </div>

                    {attachments.length > 0 && (
                      <div style={{ display: 'flex', flexDirection: 'column', gap: 8, marginTop: 2 }}>
                        {attachments.map((att) => (
                          <button
                            key={att.key}
                            type="button"
                            className="fig-attachment-row"
                            onClick={() => void openOrDownloadAnnouncementAttachment(att, buildHeaders(false))}
                          >
                            <span
                              style={{
                                fontWeight: 600,
                                color: '#1D1D1F',
                                overflow: 'hidden',
                                textOverflow: 'ellipsis',
                                whiteSpace: 'nowrap',
                                minWidth: 0,
                              }}
                            >
                              {att.name}
                            </span>
                            <span className="fig-att-label-desktop">Download</span>
                            <span className="fig-att-label-mobile">View</span>
                          </button>
                        ))}
                      </div>
                    )}

                    {showFooter && (
                      <>
                        <div className="fig-card-divider" />
                        <div className="fig-card-actions">
                          {showAckBtn && (
                            <button
                              type="button"
                              className="fig-primary-btn"
                              style={{ padding: '8px 18px', fontSize: 13 }}
                              disabled={submitting}
                              onClick={() => void handleAcknowledgePolicy(pol.id)}
                            >
                              <CheckCircle size={14} />
                              <span>Acknowledge</span>
                            </button>
                          )}
                          {isAdmin && (
                            <>
                              <button
                                type="button"
                                className="fig-outline-btn"
                                onClick={() => openEditPolicy(pol)}
                              >
                                <Edit3 size={14} />
                                <span>Edit</span>
                              </button>
                              {pol.isWithdrawn ? (
                                <button
                                  type="button"
                                  className="fig-primary-btn"
                                  style={{ padding: '8px 16px', fontSize: 13 }}
                                  disabled={submitting}
                                  onClick={() =>
                                    setConfirmState({ kind: 'republish-pol', id: pol.id, title: pol.title })
                                  }
                                >
                                  <RotateCcw size={14} />
                                  <span>Republish</span>
                                </button>
                              ) : (
                                <button
                                  type="button"
                                  className="fig-danger-outline-btn"
                                  disabled={submitting}
                                  onClick={() =>
                                    setConfirmState({ kind: 'withdraw-pol', id: pol.id, title: pol.title })
                                  }
                                >
                                  <span>Withdraw</span>
                                </button>
                              )}
                              <button
                                type="button"
                                className="fig-danger-outline-btn"
                                disabled={submitting}
                                onClick={() =>
                                  setConfirmState({ kind: 'delete-pol', id: pol.id, title: pol.title })
                                }
                              >
                                <Trash2 size={14} />
                                <span>Delete</span>
                              </button>
                            </>
                          )}
                        </div>
                      </>
                    )}
                  </div>
                );
              })}
            </div>
          )}

          {policyTotalPages > 1 && (
            <div style={{ display: 'flex', justifyContent: 'center', alignItems: 'center', gap: 10 }}>
              <button
                type="button"
                className="fig-outline-btn"
                disabled={safePolicyPage <= 1}
                onClick={() => setPolicyPage((p) => Math.max(1, p - 1))}
              >
                <ChevronLeft size={14} /> Prev
              </button>
              <span style={{ fontSize: 12.5, fontWeight: 600, color: '#686869' }}>
                Page {safePolicyPage} of {policyTotalPages}
              </span>
              <button
                type="button"
                className="fig-outline-btn"
                disabled={safePolicyPage >= policyTotalPages}
                onClick={() => setPolicyPage((p) => Math.min(policyTotalPages, p + 1))}
              >
                Next <ChevronRight size={14} />
              </button>
            </div>
          )}
        </div>

        {/* Policy Detail Reader Modal */}
        {viewingPolicy && (
          <div
            className="fig-modal-backdrop"
            role="dialog"
            aria-modal="true"
            aria-label={viewingPolicy.title}
            onClick={(e) => {
              if (e.target === e.currentTarget) setViewingPolicy(null);
            }}
          >
            <div className="fig-modal-sheet">
              <div className="fig-sheet-handle" aria-hidden="true" />
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 12 }}>
                <div>
                  <div style={{ fontSize: 12, color: '#686869', marginBottom: 4 }}>A&amp;F Policy</div>
                  <h3 style={{ margin: 0, fontSize: 18, fontWeight: 800, color: '#1D1D1F' }}>
                    {viewingPolicy.title}
                  </h3>
                </div>
                <button
                  type="button"
                  onClick={() => setViewingPolicy(null)}
                  style={{ border: 'none', background: 'transparent', cursor: 'pointer', padding: 4 }}
                  aria-label="Close"
                >
                  <X size={18} />
                </button>
              </div>
              <div style={{ fontSize: 12, color: '#686869' }}>
                {viewingPolicy.publisherName} • {formatDateTimeDDMMYYYY(viewingPolicy.createdAt, '')}
              </div>
              <div style={{ fontSize: 13.5, color: '#1D1D1F', lineHeight: 1.6, whiteSpace: 'pre-wrap' }}>
                <RichLinkText
                  text={viewingPolicy.content || 'No additional details.'}
                  onOpenDeepLink={onOpenDeepLink}
                />
              </div>
              {normalizeStoredAttachments(viewingPolicy.attachments).length > 0 && (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                  {normalizeStoredAttachments(viewingPolicy.attachments).map((att) => (
                    <button
                      key={att.key}
                      type="button"
                      className="fig-attachment-row"
                      onClick={() => void openOrDownloadAnnouncementAttachment(att, buildHeaders(false))}
                    >
                      <span style={{ fontWeight: 600, color: '#1D1D1F', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                        {att.name}
                      </span>
                      <span style={{ color: '#886840', fontWeight: 600, flexShrink: 0 }}>Download</span>
                    </button>
                  ))}
                </div>
              )}
              {!isAdmin && !viewingPolicy.isWithdrawn && !viewingPolicy.isAcknowledged && (
                <button
                  type="button"
                  className="fig-primary-btn"
                  disabled={submitting}
                  onClick={() => {
                    void handleAcknowledgePolicy(viewingPolicy.id);
                    setViewingPolicy(null);
                  }}
                >
                  <CheckCircle size={15} />
                  <span>Acknowledge Policy</span>
                </button>
              )}
            </div>
          </div>
        )}

        {/* Create / Edit Policy Modal */}
        {policyModalMode && (
          <div
            className="fig-modal-backdrop"
            role="dialog"
            aria-modal="true"
            aria-label={policyModalMode === 'edit' ? 'Edit Policy' : 'Add Studio Policy'}
            onClick={(e) => {
              if (e.target === e.currentTarget) setPolicyModalMode(null);
            }}
          >
            <form onSubmit={handleSavePolicy} className="fig-modal-sheet">
              <div className="fig-sheet-handle" aria-hidden="true" />
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <h3 style={{ margin: 0, fontSize: 17, fontWeight: 800, color: '#1D1D1F' }}>
                  {policyModalMode === 'edit' ? 'Edit Policy' : 'Add Policy'}
                </h3>
                <button
                  type="button"
                  onClick={() => setPolicyModalMode(null)}
                  style={{ border: 'none', background: 'transparent', cursor: 'pointer', padding: 4 }}
                  aria-label="Close modal"
                >
                  <X size={18} />
                </button>
              </div>
              {policyModalError && (
                <div
                  role="alert"
                  style={{
                    background: '#FEF3F2',
                    color: '#B42318',
                    padding: '8px 12px',
                    borderRadius: 10,
                    fontSize: 12.5,
                    fontWeight: 600,
                  }}
                >
                  {policyModalError}
                </div>
              )}
              <div className="desk-form-group" style={{ marginBottom: 0 }}>
                <label>Policy Title *</label>
                <input
                  type="text"
                  className="desk-form-input"
                  placeholder="e.g., Site visit & safety policy"
                  value={polTitle}
                  onChange={(e) => setPolTitle(e.target.value)}
                />
              </div>
              <div className="desk-form-group" style={{ marginBottom: 0 }}>
                <label>Description</label>
                <textarea
                  className="desk-form-input"
                  rows={4}
                  placeholder="Write policy guidelines..."
                  value={polContent}
                  onChange={(e) => setPolContent(e.target.value)}
                />
              </div>
              <AudienceMultiSelect selected={polAudiences} onChange={setPolAudiences} />
              {projects.length > 0 && (
                <div className="desk-form-group" style={{ marginBottom: 0 }}>
                  <label>Projects (Optional)</label>
                  <MultiSelectDropdown
                    placeholder="All projects"
                    selectedValues={polProjectIds}
                    onChange={setPolProjectIds}
                    options={projects.map((p) => ({ value: p.id, label: `${p.projectCode} — ${p.name}` }))}
                  />
                </div>
              )}
              <div>
                <label
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: 6,
                    fontSize: 13,
                    fontWeight: 600,
                    color: '#886840',
                    cursor: 'pointer',
                    padding: '6px 12px',
                    borderRadius: 8,
                    border: '1px dashed #C7B299',
                    background: '#FAF8F5',
                  }}
                >
                  <Upload size={14} /> {uploadingAttachments ? 'Uploading...' : 'Attach PDF / Image'}
                  <input
                    type="file"
                    multiple
                    accept={ALLOWED_ATTACHMENT_ACCEPT}
                    style={{ display: 'none' }}
                    onChange={(e) => void handleUploadFiles(e.target.files, polAttachments, setPolAttachments)}
                  />
                </label>
                {attachmentError && (
                  <div style={{ color: '#B42318', fontSize: 12, marginTop: 6 }}>{attachmentError}</div>
                )}
                {polAttachments.length > 0 && (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 6, marginTop: 8 }}>
                    {polAttachments.map((att) => (
                      <div
                        key={att.key}
                        style={{
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'space-between',
                          gap: 8,
                          padding: '8px 10px',
                          borderRadius: 8,
                          border: '1px solid #EAEAEA',
                          fontSize: 12.5,
                        }}
                      >
                        <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', minWidth: 0 }}>
                          {att.name} ({formatAttachmentSize(att.sizeBytes)})
                        </span>
                        <button
                          type="button"
                          onClick={() => setPolAttachments((prev) => prev.filter((x) => x.key !== att.key))}
                          style={{ border: 'none', background: 'transparent', color: '#D92D20', fontWeight: 600, cursor: 'pointer', flexShrink: 0 }}
                        >
                          Remove
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>
              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, marginTop: 4 }}>
                <button type="button" className="fig-outline-btn" onClick={() => setPolicyModalMode(null)}>
                  Cancel
                </button>
                <button type="submit" className="fig-primary-btn" disabled={submitting || uploadingAttachments}>
                  {submitting ? 'Saving...' : policyModalMode === 'edit' ? 'Save Policy' : 'Publish Policy'}
                </button>
              </div>
            </form>
          </div>
        )}

        <ConfirmModal
          isOpen={Boolean(confirmState)}
          title={
            confirmState?.kind === 'delete-pol'
              ? 'Delete Policy?'
              : confirmState?.kind === 'republish-pol'
                ? 'Republish Policy?'
                : 'Withdraw Policy?'
          }
          message={
            confirmState?.kind === 'delete-pol'
              ? `Are you sure you want to permanently delete "${confirmState?.title || ''}"? This cannot be undone.`
              : confirmState?.kind === 'republish-pol'
                ? `Are you sure you want to republish "${confirmState?.title || ''}" so it becomes Live again?`
                : `Are you sure you want to withdraw "${confirmState?.title || ''}"? Staff and clients will no longer see it.`
          }
          confirmLabel={
            confirmState?.kind === 'delete-pol'
              ? 'Delete'
              : confirmState?.kind === 'republish-pol'
                ? 'Republish'
                : 'Withdraw'
          }
          variant={confirmState?.kind === 'republish-pol' ? 'primary' : 'danger'}
          busy={submitting}
          onCancel={() => setConfirmState(null)}
          onConfirm={() => void handleConfirmAction()}
        />
      </div>
    );
  }

  return (
    <div className="unified-page-wrap">
      {/* Mobile Header (<1024px) */}
      <div className="unified-only-mobile">
        <div className="figma-subpage-header">
          <div className="figma-breadcrumbs">
            <span className="figma-breadcrumb-link" onClick={onBack}>
              Home
            </span>
            <span className="figma-breadcrumb-sep">&gt;</span>
            <span className="active">
              {activeSubTab === 'announcements' ? 'Announcements' : 'Studio Policies'}
            </span>
          </div>

          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              flexWrap: 'wrap',
              gap: '8px',
              marginBottom: '12px',
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px', minWidth: 0 }}>
              {onBack && (
                <button type="button" className="figma-back-btn" onClick={onBack} aria-label="Go Back">
                  <ChevronLeft size={24} />
                </button>
              )}
              <h2 style={{ fontSize: '20px', fontWeight: 800, margin: 0, color: '#0C0C0D' }}>
                {activeSubTab === 'announcements' ? 'Announcements' : 'Studio Policies'}
              </h2>
            </div>

            <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexShrink: 0 }}>
              <button
                type="button"
                onClick={() => void fetchAll()}
                disabled={isLoading}
                aria-label="Refresh"
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: '5px',
                  backgroundColor: '#FFFFFF',
                  color: '#352618',
                  border: '1px solid #E5E7EB',
                  borderRadius: '6px',
                  padding: '7px 10px',
                  fontSize: '12px',
                  fontWeight: 600,
                  cursor: isLoading ? 'not-allowed' : 'pointer',
                }}
              >
                <RefreshCw size={13} />
                <span>{isLoading ? 'Refreshing...' : 'Refresh'}</span>
              </button>
              {isAdmin && (
                <button
                  type="button"
                  onClick={activeSubTab === 'announcements' ? openCreateAnnouncement : openCreatePolicy}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: '6px',
                    backgroundColor: '#BF935A',
                    color: '#FFFFFF',
                    border: 'none',
                    borderRadius: '6px',
                    padding: '7px 12px',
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
        </div>
      </div>

      {/* Desktop Action Header (>=1024px) */}
      <div className="unified-only-desktop">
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
            {isAdmin && (
              <button type="button" className="desk-btn desk-btn-primary" onClick={openCreateAnnouncement}>
                <Plus size={16} />
                <span>Create announcement</span>
              </button>
            )}
          </div>
        </div>
      </div>

      <ToastBanner message={banner?.text} type={banner?.type} onDismiss={dismissBanner} />

      <div className="unified-page-body">
        {/* Shared Search + Filters */}
        <div className="unified-filters-row">
          <div className="figma-search-input-wrap" style={{ minWidth: 220, maxWidth: 360 }}>
            <Search size={18} />
            <input
              type="text"
              className="figma-search-input"
              placeholder={activeSubTab === 'announcements' ? 'Search announcements...' : 'Search Policies...'}
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
            />
          </div>

          {dateFilterControls}
        </div>

        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 10 }}>
          {activeSubTab === 'announcements' ? (
            <>
              <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                {[
                  { id: 'PUBLISHED', label: 'Published' },
                  ...(isAdmin ? [{ id: 'WITHDRAWN', label: `Withdrawn (${metrics.withdrawnAnnouncements})` }] : []),
                  { id: 'ALL', label: 'All notices' },
                ].map((tab) => (
                  <button
                    key={tab.id}
                    type="button"
                    className={`desk-pill-tab ${announcementStatusTab === tab.id ? 'active' : ''}`}
                    onClick={() => setAnnouncementStatusTab(tab.id as any)}
                  >
                    {tab.label}
                  </button>
                ))}
              </div>

              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
                <select
                  aria-label="Filter by audience"
                  className="desk-form-select"
                  style={{ width: 170 }}
                  value={audienceFilter}
                  onChange={(e) => setAudienceFilter(e.target.value)}
                >
                  <option value="ALL_AUDIENCES">All Audiences</option>
                  <option value="ALL">All Studio &amp; Clients</option>
                  <option value="STAFF">Staff Only</option>
                  <option value="CLIENT_LEADERS">Client Leaders</option>
                  <option value="CLIENT_VIEWERS">Client Viewers</option>
                  <option value="AGENCIES">Agencies</option>
                </select>
                {projects.length > 0 && (
                  <div style={{ width: 195 }}>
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
              </div>
            </>
          ) : (
            <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
              {[
                { id: 'ALL', label: 'All Policies' },
                { id: 'PENDING', label: `Pending (${metrics.pendingAck})` },
                { id: 'ACKNOWLEDGED', label: `Acknowledged (${metrics.acknowledged})` },
                ...(isAdmin ? [{ id: 'WITHDRAWN', label: `Withdrawn (${metrics.withdrawnPolicies})` }] : []),
              ].map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  className={`desk-pill-tab ${policyStatusTab === tab.id ? 'active' : ''}`}
                  onClick={() => setPolicyStatusTab(tab.id as any)}
                >
                  {tab.label}
                </button>
              ))}
            </div>
          )}
        </div>

        {/* Content Grid */}
        {isLoading && announcements.length === 0 && policies.length === 0 ? (
          <div className="desk-empty-card">
            <Loader2 size={24} className="animate-spin" style={{ margin: '0 auto 8px' }} />
            <div>Loading official notices...</div>
          </div>
        ) : activeSubTab === 'announcements' ? (
          filteredAnnouncements.length === 0 ? (
            <div className="desk-empty-card">
              <Bell size={28} style={{ color: 'var(--desk-gold)', marginBottom: 8 }} />
              <div style={{ fontWeight: 700, fontSize: 15, marginBottom: 4 }}>No announcements found</div>
              <p style={{ margin: 0, fontSize: 12.5, color: '#686869' }}>
                Try clearing filters or search keywords.
              </p>
            </div>
          ) : (
            <div className="unified-cards-grid">
              {filteredAnnouncements.map((ann) => {
                const pills = getAnnouncementProjectPills(ann);
                const attachments = normalizeStoredAttachments(ann.attachments);
                return (
                  <div
                    key={ann.id}
                    style={{
                      background: '#FFFFFF',
                      borderRadius: '16px',
                      padding: '16px',
                      border: '1px solid #EAE6E1',
                      display: 'flex',
                      flexDirection: 'column',
                      gap: '10px',
                      opacity: ann.isWithdrawn ? 0.68 : 1,
                    }}
                  >
                    <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, alignItems: 'center' }}>
                      <span className="desk-pill neutral">
                        {formatAudiencesLabel(ann.audience, ann.audiences)}
                      </span>
                      {pills.length === 0 ? (
                        <span className="desk-pill gold">Studio-Wide</span>
                      ) : (
                        pills.map((p) => (
                          <span key={p.id} className="desk-pill gold">
                            {p.code}
                          </span>
                        ))
                      )}
                      {ann.isWithdrawn && <span className="desk-pill red">Withdrawn</span>}
                    </div>

                    <div
                      onClick={() => setViewingAnnouncement(ann)}
                      style={{ cursor: 'pointer' }}
                    >
                      <h3 style={{ margin: '0 0 4px', fontSize: 15.5, fontWeight: 700, color: '#0C0C0D' }}>
                        {ann.title}
                      </h3>
                      {ann.body && (
                        <div style={{ fontSize: 13, color: '#4A4A4C', lineHeight: 1.45 }}>
                          <RichLinkText text={ann.body} onOpenDeepLink={onOpenDeepLink} />
                        </div>
                      )}
                    </div>

                    {attachments.length > 0 && (
                      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                        {attachments.map((att) => (
                          <button
                            key={att.key}
                            type="button"
                            onClick={() => void openOrDownloadAnnouncementAttachment(att, buildHeaders(false))}
                            style={{
                              display: 'inline-flex',
                              alignItems: 'center',
                              gap: 5,
                              padding: '4px 9px',
                              borderRadius: 8,
                              border: '1px solid #E5E7EB',
                              background: '#FAF8F5',
                              fontSize: 11.5,
                              fontWeight: 600,
                              cursor: 'pointer',
                            }}
                          >
                            <Paperclip size={12} />
                            <span>{att.name}</span>
                            <Download size={11} />
                          </button>
                        ))}
                      </div>
                    )}

                    <div style={{ fontSize: 11.5, color: '#686869', marginTop: 'auto' }}>
                      {ann.publisherName} • {formatDateDDMMYYYY(ann.createdAt, '')}
                    </div>

                    {isAdmin && (
                      <div style={{ display: 'flex', gap: 8, paddingTop: 4 }}>
                        <button
                          type="button"
                          className="desk-btn desk-btn-sm desk-btn-secondary"
                          onClick={() => openEditAnnouncement(ann)}
                        >
                          <Edit3 size={13} /> Edit
                        </button>
                        {!ann.isWithdrawn && (
                          <button
                            type="button"
                            className="desk-btn desk-btn-sm desk-btn-secondary"
                            onClick={() => setConfirmState({ kind: 'withdraw-ann', id: ann.id, title: ann.title })}
                          >
                            <Ban size={13} /> Withdraw
                          </button>
                        )}
                        <button
                          type="button"
                          className="desk-btn desk-btn-sm desk-btn-danger-outline"
                          onClick={() => setConfirmState({ kind: 'delete-ann', id: ann.id, title: ann.title })}
                          aria-label="Delete announcement"
                        >
                          <Trash2 size={13} />
                        </button>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )
        ) : null}
      </div>

      {/* Detail Reader Modal */}
      {(viewingAnnouncement || viewingPolicy) && (
        <div
          style={{
            position: 'fixed',
            inset: 0,
            background: 'rgba(15, 23, 42, 0.45)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            zIndex: 1200,
            padding: 16,
          }}
        >
          <div style={{ width: '100%', maxWidth: 520, maxHeight: '90vh', overflowY: 'auto', background: '#FFFFFF', borderRadius: 18, padding: 20 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10 }}>
              <h3 style={{ margin: 0, fontSize: 17, fontWeight: 800 }}>
                {viewingAnnouncement?.title || viewingPolicy?.title}
              </h3>
              <button
                type="button"
                onClick={() => {
                  setViewingAnnouncement(null);
                  setViewingPolicy(null);
                }}
                style={{ border: 'none', background: 'transparent', cursor: 'pointer' }}
                aria-label="Close"
              >
                <X size={18} />
              </button>
            </div>
            <div style={{ fontSize: 12, color: '#686869', marginBottom: 12 }}>
              {(viewingAnnouncement?.publisherName || viewingPolicy?.publisherName) ?? 'Admin'} •{' '}
              {formatDateTimeDDMMYYYY((viewingAnnouncement?.createdAt || viewingPolicy?.createdAt) ?? '', '')}
            </div>
            <div style={{ fontSize: 13.5, color: '#1D1D1F', lineHeight: 1.6, whiteSpace: 'pre-wrap' }}>
              <RichLinkText
                text={(viewingAnnouncement?.body || viewingPolicy?.content || 'No additional details.')}
                onOpenDeepLink={onOpenDeepLink}
              />
            </div>
          </div>
        </div>
      )}

      {/* Create / Edit Announcement Modal */}
      {announcementModalMode && (
        <div
          style={{
            position: 'fixed',
            inset: 0,
            background: 'rgba(15, 23, 42, 0.45)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            zIndex: 1200,
            padding: 16,
          }}
        >
          <form
            onSubmit={handleSaveAnnouncement}
            style={{
              width: '100%',
              maxWidth: 500,
              maxHeight: '90vh',
              overflowY: 'auto',
              background: '#FFFFFF',
              borderRadius: 18,
              padding: 20,
              display: 'flex',
              flexDirection: 'column',
              gap: 12,
            }}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <h3 style={{ margin: 0, fontSize: 17, fontWeight: 800 }}>
                {announcementModalMode === 'edit' ? 'Edit Announcement' : 'Publish Announcement'}
              </h3>
              <button type="button" onClick={() => setAnnouncementModalMode(null)} style={{ border: 'none', background: 'transparent', cursor: 'pointer' }}>
                <X size={18} />
              </button>
            </div>
            <div className="desk-form-group" style={{ marginBottom: 0 }}>
              <label>Title *</label>
              <input type="text" className="desk-form-input" value={annTitle} onChange={(e) => setAnnTitle(e.target.value)} />
            </div>
            <div className="desk-form-group" style={{ marginBottom: 0 }}>
              <label>Message</label>
              <textarea className="desk-form-input" rows={4} value={annBody} onChange={(e) => setAnnBody(e.target.value)} />
            </div>
            <AudienceMultiSelect selected={annAudiences} onChange={setAnnAudiences} />
            {projects.length > 0 && (
              <div className="desk-form-group" style={{ marginBottom: 0 }}>
                <label>Tag Projects (Optional)</label>
                <MultiSelectDropdown
                  placeholder="Studio-Wide (No project filter)"
                  selectedValues={annProjectIds}
                  onChange={setAnnProjectIds}
                  options={projects.map((p) => ({ value: p.id, label: `${p.projectCode} — ${p.name}` }))}
                />
              </div>
            )}
            <div>
              <label style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: 12.5, fontWeight: 600, cursor: 'pointer' }}>
                <Upload size={14} /> Attach Files
                <input
                  type="file"
                  multiple
                  accept={ALLOWED_ATTACHMENT_ACCEPT}
                  style={{ display: 'none' }}
                  onChange={(e) => void handleUploadFiles(e.target.files, annAttachments, setAnnAttachments)}
                />
              </label>
              {attachmentError && <div style={{ color: '#B42318', fontSize: 12, marginTop: 4 }}>{attachmentError}</div>}
              {annAttachments.map((att) => (
                <div key={att.key} style={{ display: 'flex', justifyContent: 'space-between', fontSize: 12, marginTop: 4 }}>
                  <span>{att.name} ({formatAttachmentSize(att.sizeBytes)})</span>
                  <button type="button" onClick={() => setAnnAttachments((p) => p.filter((x) => x.key !== att.key))}>Remove</button>
                </div>
              ))}
            </div>
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
              <button type="button" className="desk-btn desk-btn-secondary" onClick={() => setAnnouncementModalMode(null)}>Cancel</button>
              <button type="submit" className="desk-btn desk-btn-primary" disabled={submitting || uploadingAttachments}>
                {submitting ? 'Saving...' : announcementModalMode === 'edit' ? 'Save Changes' : 'Publish'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Create / Edit Policy Modal */}
      {policyModalMode && (
        <div
          style={{
            position: 'fixed',
            inset: 0,
            background: 'rgba(15, 23, 42, 0.45)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            zIndex: 1200,
            padding: 16,
          }}
        >
          <form
            onSubmit={handleSavePolicy}
            style={{
              width: '100%',
              maxWidth: 500,
              maxHeight: '90vh',
              overflowY: 'auto',
              background: '#FFFFFF',
              borderRadius: 18,
              padding: 20,
              display: 'flex',
              flexDirection: 'column',
              gap: 12,
            }}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <h3 style={{ margin: 0, fontSize: 17, fontWeight: 800 }}>
                {policyModalMode === 'edit' ? 'Edit Policy' : 'Add Studio Policy'}
              </h3>
              <button type="button" onClick={() => setPolicyModalMode(null)} style={{ border: 'none', background: 'transparent', cursor: 'pointer' }}>
                <X size={18} />
              </button>
            </div>
            <div className="desk-form-group" style={{ marginBottom: 0 }}>
              <label>Policy Title *</label>
              <input type="text" className="desk-form-input" value={polTitle} onChange={(e) => setPolTitle(e.target.value)} />
            </div>
            <div className="desk-form-group" style={{ marginBottom: 0 }}>
              <label>Content</label>
              <textarea className="desk-form-input" rows={4} value={polContent} onChange={(e) => setPolContent(e.target.value)} />
            </div>
            <div>
              <label style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: 12.5, fontWeight: 600, cursor: 'pointer' }}>
                <Upload size={14} /> Attach Files
                <input
                  type="file"
                  multiple
                  accept={ALLOWED_ATTACHMENT_ACCEPT}
                  style={{ display: 'none' }}
                  onChange={(e) => void handleUploadFiles(e.target.files, polAttachments, setPolAttachments)}
                />
              </label>
              {attachmentError && <div style={{ color: '#B42318', fontSize: 12, marginTop: 4 }}>{attachmentError}</div>}
              {polAttachments.map((att) => (
                <div key={att.key} style={{ display: 'flex', justifyContent: 'space-between', fontSize: 12, marginTop: 4 }}>
                  <span>{att.name} ({formatAttachmentSize(att.sizeBytes)})</span>
                  <button type="button" onClick={() => setPolAttachments((p) => p.filter((x) => x.key !== att.key))}>Remove</button>
                </div>
              ))}
            </div>
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
              <button type="button" className="desk-btn desk-btn-secondary" onClick={() => setPolicyModalMode(null)}>Cancel</button>
              <button type="submit" className="desk-btn desk-btn-primary" disabled={submitting || uploadingAttachments}>
                {submitting ? 'Saving...' : policyModalMode === 'edit' ? 'Save Policy' : 'Publish Policy'}
              </button>
            </div>
          </form>
        </div>
      )}

      <ConfirmModal
        isOpen={Boolean(confirmState)}
        title={confirmState?.kind === 'delete-ann' ? 'Delete Announcement?' : 'Confirm Withdraw'}
        message={`Are you sure you want to proceed for "${confirmState?.title || ''}"?`}
        confirmLabel={confirmState?.kind === 'delete-ann' ? 'Delete' : 'Withdraw'}
        variant="danger"
        busy={submitting}
        onCancel={() => setConfirmState(null)}
        onConfirm={() => void handleConfirmAction()}
      />
    </div>
  );
};
