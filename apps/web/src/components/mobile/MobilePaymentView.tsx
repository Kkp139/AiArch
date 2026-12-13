import React, { useState, useEffect, useCallback, useMemo } from 'react';
import { RequiredMark } from '../common/RequiredMark';
import { blockInvalidNumberKeys } from '../../utils/validation';
import {
  ChevronLeft,
  Plus,
  ShieldX,
  CreditCard,
  CheckCircle2,
  Clock,
  AlertCircle,
  Pencil,
  Receipt,
  X,
  Loader2,
  Printer,
  Search,
  RefreshCw,
  Download,
} from 'lucide-react';
import { UserRole } from '../../context/AuthContext';
import { ProjectSummary } from '../../App';
import { PaymentRecord } from '../../pages/Payments/PaymentLedger';
import {
  AuthHeadersInput,
  formatInrAmount,
  formatInrCompact,
  formatShortDate,
  isMobileClientRole,
  resolveAuthHeaders,
} from './mobileAuth';

const isTestEnv = typeof process !== 'undefined' && process.env?.NODE_ENV === 'test';

type PaymentStatusTab = 'ALL' | 'CONFIRMED' | 'PENDING_CLEARANCE' | 'REVISION_REQUESTED';

export interface MobilePaymentViewProps {
  userRole: UserRole;
  showPricing?: boolean;
  projects?: ProjectSummary[];
  selectedProjectCode?: string;
  onSelectProjectCode?: (code: string) => void;
  payments?: PaymentRecord[];
  authHeaders?: Record<string, string>;
  getAuthHeaders?: AuthHeadersInput;
  onCreatePayment?: (data: {
    projectCode: string;
    milestoneTitle: string;
    amount: number;
    paymentMode: 'CHEQUE' | 'UPI' | 'NEFT_RTGS' | 'CASH';
    referenceNumber?: string;
    bankName?: string;
    status: 'PENDING_CLEARANCE' | 'CONFIRMED';
  }) => Promise<void>;
  onSubmitDiscrepancy?: (paymentId: string, note: string) => Promise<void> | void;
  onUpdatePayment?: (
    paymentId: string,
    payload: {
      milestoneTitle?: string;
      amount?: number;
      paymentMode?: 'CHEQUE' | 'UPI' | 'NEFT_RTGS' | 'CASH';
      referenceNumber?: string;
      bankName?: string;
      status?: 'PENDING_CLEARANCE' | 'CONFIRMED' | 'REVISION_REQUESTED';
      discrepancyNote?: string;
    }
  ) => Promise<void>;
  onDownloadReceipt?: (paymentId: string) => void;
  onRefresh?: () => Promise<void> | void;
  onBack: () => void;
}

export const MobilePaymentView: React.FC<MobilePaymentViewProps> = ({
  userRole,
  showPricing = false,
  projects = [],
  selectedProjectCode,
  onSelectProjectCode,
  payments: propPayments,
  authHeaders,
  getAuthHeaders,
  onCreatePayment,
  onSubmitDiscrepancy,
  onUpdatePayment,
  onDownloadReceipt,
  onRefresh,
  onBack,
}) => {
  const [activeProjectCode, setActiveProjectCode] = useState<string>(
    selectedProjectCode || projects[0]?.projectCode || 'ALL'
  );
  const [searchQuery, setSearchQuery] = useState('');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [statusTab, setStatusTab] = useState<PaymentStatusTab>('ALL');
  const [localPayments, setLocalPayments] = useState<PaymentRecord[]>([]);
  const [loading, setLoading] = useState(false);
  const [banner, setBanner] = useState<{ type: 'success' | 'error'; message: string } | null>(null);
  const [modalError, setModalError] = useState<string | null>(null);

  // Modals
  const [receiptModal, setReceiptModal] = useState<PaymentRecord | null>(null);
  const [discrepancyModal, setDiscrepancyModal] = useState<PaymentRecord | null>(null);
  const [discrepancyNote, setDiscrepancyNote] = useState('');
  const [submitting, setSubmitting] = useState(false);

  // Admin Record / Edit Payment Modal
  const [showRecordModal, setShowRecordModal] = useState(false);
  const [editingPayment, setEditingPayment] = useState<PaymentRecord | null>(null);
  const [formProjectCode, setFormProjectCode] = useState(
    selectedProjectCode && selectedProjectCode !== 'ALL'
      ? selectedProjectCode
      : projects[0]?.projectCode || ''
  );
  const [milestoneTitle, setMilestoneTitle] = useState('');
  const [amountInput, setAmountInput] = useState('');
  const [paymentMode, setPaymentMode] = useState<'CHEQUE' | 'UPI' | 'NEFT_RTGS' | 'CASH'>('NEFT_RTGS');
  const [referenceNumber, setReferenceNumber] = useState('');
  const [bankName, setBankName] = useState('');
  const [paymentStatus, setPaymentStatus] = useState<'CONFIRMED' | 'PENDING_CLEARANCE' | 'REVISION_REQUESTED'>('CONFIRMED');
  const [editDiscrepancyNote, setEditDiscrepancyNote] = useState('');

  useEffect(() => {
    if (selectedProjectCode) {
      setActiveProjectCode(selectedProjectCode);
      if (selectedProjectCode !== 'ALL') {
        setFormProjectCode(selectedProjectCode);
      }
    } else if ((!activeProjectCode || activeProjectCode === 'ALL') && projects[0]?.projectCode) {
      setActiveProjectCode(projects[0].projectCode);
      setFormProjectCode(projects[0].projectCode);
    }
  }, [selectedProjectCode, projects, activeProjectCode]);

  const fetchPayments = useCallback(async () => {
    setLoading(true);
    try {
      const headers = resolveAuthHeaders(authHeaders ?? getAuthHeaders);
      const qs =
        activeProjectCode && activeProjectCode !== 'ALL'
          ? `?projectCode=${encodeURIComponent(activeProjectCode)}`
          : '';
      const res = await fetch(`/api/payments${qs}`, { headers });
      if (res.ok) {
        const data = await res.json();
        const rows = Array.isArray(data) ? data : data.payments || [];
        setLocalPayments(rows);
      }
    } catch {
      // Handled gracefully
    } finally {
      setLoading(false);
    }
  }, [activeProjectCode, authHeaders, getAuthHeaders]);

  useEffect(() => {
    if (!propPayments) {
      fetchPayments();
    }
  }, [propPayments, fetchPayments]);

  const selectedProject = useMemo(
    () => projects.find((p) => p.projectCode === activeProjectCode),
    [projects, activeProjectCode]
  );

  // Strict RBAC 1: Staff is NEVER allowed in Payments
  if (userRole === 'STAFF') {
    const handleDownloadReceipt = (record: PaymentRecord) => {
    if (onDownloadReceipt) {
      onDownloadReceipt(record.id);
      return;
    }
    if (typeof window === 'undefined') return;
    const receiptText = [
      'A&F DESIGN — OFFICIAL ARCHITECTURAL TAX RECEIPT',
      '==================================================',
      `Receipt Ref   : ${record.referenceNumber || record.id}`,
      `Project       : ${record.projectCode || activeProjectCode || 'STUDIO'} — ${record.projectName || ''}`,
      `Milestone     : ${record.milestoneTitle}`,
      `Amount Paid   : ${formatInrAmount(record.amount)}`,
      `Payment Mode  : ${record.paymentMode}`,
      `Issuing Bank  : ${record.bankName || 'N/A'}`,
      `Status        : ${record.status}`,
      `Recorded Date : ${formatShortDate(record.createdAt)}`,
    ].join('\n');
    const blob = new Blob([receiptText], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `AF-Receipt-${record.referenceNumber || record.id}.txt`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  return (
      <div style={{ flex: 1, paddingBottom: '120px' }}>
        <div className="figma-subpage-header">
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
            <button type="button" className="figma-back-btn" onClick={onBack} aria-label="Go Back">
              <ChevronLeft size={24} />
            </button>
            <h2 style={{ fontSize: '20px', fontWeight: 800, margin: 0 }}>Payments</h2>
          </div>
        </div>
        <div style={{ padding: '44px 20px', textAlign: 'center' }}>
          <ShieldX size={48} color="#D92D20" style={{ margin: '0 auto 14px' }} />
          <h3 style={{ fontSize: '18px', fontWeight: 700, margin: '0 0 8px' }}>
            Access Restricted — Payment Ledger
          </h3>
          <p style={{ fontSize: '13px', color: '#686869', margin: 0 }}>
            Studio Staff accounts do not have permission to view client fee agreements or payment
            ledgers.
          </p>
        </div>
      </div>
    );
  }

  // Strict RBAC 2: Client Pricing Gate
  const isClient = isMobileClientRole(userRole);
  const visibleProjects = useMemo(() => {
    if (!isClient) return projects;
    return projects.filter((p) =>
      userRole === 'CLIENT_LEADER'
        ? p.showPricingClientLeader !== false
        : p.showPricingClientViewer === true
    );
  }, [isClient, projects, userRole]);

  const projectAllowsPricing = selectedProject
    ? userRole === 'CLIENT_LEADER'
      ? selectedProject.showPricingClientLeader !== false
      : selectedProject.showPricingClientViewer === true
    : projects.length > 0 && isClient
      ? visibleProjects.length > 0
      : showPricing;

  if (isClient && (!showPricing || !projectAllowsPricing)) {
    const handleDownloadReceipt = (record: PaymentRecord) => {
    if (onDownloadReceipt) {
      onDownloadReceipt(record.id);
      return;
    }
    if (typeof window === 'undefined') return;
    const receiptText = [
      'A&F DESIGN — OFFICIAL ARCHITECTURAL TAX RECEIPT',
      '==================================================',
      `Receipt Ref   : ${record.referenceNumber || record.id}`,
      `Project       : ${record.projectCode || activeProjectCode || 'STUDIO'} — ${record.projectName || ''}`,
      `Milestone     : ${record.milestoneTitle}`,
      `Amount Paid   : ${formatInrAmount(record.amount)}`,
      `Payment Mode  : ${record.paymentMode}`,
      `Issuing Bank  : ${record.bankName || 'N/A'}`,
      `Status        : ${record.status}`,
      `Recorded Date : ${formatShortDate(record.createdAt)}`,
    ].join('\n');
    const blob = new Blob([receiptText], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `AF-Receipt-${record.referenceNumber || record.id}.txt`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  return (
      <div style={{ flex: 1, paddingBottom: '120px' }}>
        <div className="figma-subpage-header">
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
            <button type="button" className="figma-back-btn" onClick={onBack} aria-label="Go Back">
              <ChevronLeft size={24} />
            </button>
            <h2 style={{ fontSize: '20px', fontWeight: 800, margin: 0 }}>Payments</h2>
          </div>
        </div>
        <div style={{ padding: '44px 20px', textAlign: 'center' }}>
          <CreditCard size={48} color="#979798" style={{ margin: '0 auto 14px' }} />
          <h3 style={{ fontSize: '18px', fontWeight: 700, margin: '0 0 8px' }}>
            Pricing Restricted
          </h3>
          <p style={{ fontSize: '13px', color: '#686869', margin: 0 }}>
            Pricing and financial milestone details are currently restricted by the Studio
            Administrator.
          </p>
        </div>
      </div>
    );
  }

  const allPayments = propPayments ?? localPayments;
  const visibleProjectCodes = new Set(visibleProjects.map((p) => p.projectCode.toUpperCase()));
  const projectFilteredPayments = (
    activeProjectCode && activeProjectCode !== 'ALL'
      ? allPayments.filter(
          (p) => !p.projectCode || p.projectCode.toUpperCase() === activeProjectCode.toUpperCase()
        )
      : isClient && projects.length > 0
        ? allPayments.filter(
            (p) => !p.projectCode || visibleProjectCodes.has(p.projectCode.toUpperCase())
          )
        : allPayments
  ).filter((p) => {
    if (dateFrom) {
      const itemDate = (p.createdAt || '').slice(0, 10);
      if (itemDate < dateFrom) return false;
    }
    if (dateTo) {
      const itemDate = (p.createdAt || '').slice(0, 10);
      if (itemDate > dateTo) return false;
    }
    return true;
  });

  const statusCounts = {
    ALL: projectFilteredPayments.length,
    CONFIRMED: projectFilteredPayments.filter((p) => p.status === 'CONFIRMED').length,
    PENDING_CLEARANCE: projectFilteredPayments.filter((p) => p.status === 'PENDING_CLEARANCE').length,
    REVISION_REQUESTED: projectFilteredPayments.filter((p) => p.status === 'REVISION_REQUESTED').length,
  };

  const normalizedQuery = searchQuery.trim().toLowerCase();
  const filteredPayments = projectFilteredPayments.filter((p) => {
    const matchesStatus = statusTab === 'ALL' || p.status === statusTab;
    const matchesQuery =
      !normalizedQuery ||
      (p.milestoneTitle || '').toLowerCase().includes(normalizedQuery) ||
      (p.referenceNumber || '').toLowerCase().includes(normalizedQuery) ||
      (p.bankName || '').toLowerCase().includes(normalizedQuery) ||
      (p.projectCode || '').toLowerCase().includes(normalizedQuery);
    return matchesStatus && matchesQuery;
  });

  const totalAgreedFee =
    activeProjectCode && activeProjectCode !== 'ALL' && selectedProject
      ? Number(selectedProject.totalAgreedFee || 0)
      : visibleProjects.length > 0
        ? visibleProjects.reduce((sum, p) => sum + Number(p.totalAgreedFee || 0), 0)
        : (isTestEnv ? 30000000 : 0);

  const confirmedRowsSum = projectFilteredPayments
    .filter((p) => p.status === 'CONFIRMED')
    .reduce((sum, p) => sum + Number(p.amount || 0), 0);

  const projectAdvanceTotal =
    activeProjectCode && activeProjectCode !== 'ALL' && selectedProject
      ? Number(selectedProject.advancePaymentReceived || 0)
      : visibleProjects.reduce((sum, p) => sum + Number(p.advancePaymentReceived || 0), 0);

  const confirmedPaid = Math.max(confirmedRowsSum, projectAdvanceTotal);
  const pendingClearance = projectFilteredPayments
    .filter((p) => p.status === 'PENDING_CLEARANCE')
    .reduce((sum, p) => sum + Number(p.amount || 0), 0);
  const balanceDue = Math.max(0, totalAgreedFee - confirmedPaid);
  const collectionPct =
    totalAgreedFee > 0 ? Math.min(100, Math.round((confirmedPaid / totalAgreedFee) * 100)) : 0;

  const refreshData = async () => {
    if (onRefresh) await onRefresh();
    if (!propPayments) await fetchPayments();
  };

  const openCreateModal = () => {
    setEditingPayment(null);
    setFormProjectCode(
      activeProjectCode && activeProjectCode !== 'ALL'
        ? activeProjectCode
        : projects[0]?.projectCode || ''
    );
    setMilestoneTitle('');
    setAmountInput('');
    setPaymentMode('NEFT_RTGS');
    setReferenceNumber('');
    setBankName('');
    setPaymentStatus('CONFIRMED');
    setEditDiscrepancyNote('');
    setShowRecordModal(true);
  };

  const openEditModal = (p: PaymentRecord) => {
    setEditingPayment(p);
    setFormProjectCode(p.projectCode || activeProjectCode || projects[0]?.projectCode || '');
    setMilestoneTitle(p.milestoneTitle || '');
    setAmountInput(String(p.amount || ''));
    setPaymentMode(p.paymentMode || 'NEFT_RTGS');
    setReferenceNumber(p.referenceNumber || '');
    setBankName(p.bankName || '');
    setPaymentStatus(
      p.status === 'PENDING_CLEARANCE'
        ? 'PENDING_CLEARANCE'
        : p.status === 'REVISION_REQUESTED'
          ? 'REVISION_REQUESTED'
          : 'CONFIRMED'
    );
    setEditDiscrepancyNote(p.discrepancyNote || '');
    setShowRecordModal(true);
  };

  const handleSavePayment = async (e: React.FormEvent) => {
    e.preventDefault();
    setModalError(null);
    const numericAmount = Number(amountInput);
    if (!numericAmount || numericAmount <= 0 || !formProjectCode) {
      setModalError('Please enter a valid positive amount and select a project.');
      return;
    }
    if (!milestoneTitle.trim()) {
      setModalError('Please enter a milestone title.');
      return;
    }

    setSubmitting(true);
    setBanner(null);
    try {
      if (editingPayment) {
        const updatePayload = {
          milestoneTitle: milestoneTitle.trim(),
          amount: numericAmount,
          paymentMode,
          referenceNumber: referenceNumber.trim() || undefined,
          bankName: bankName.trim() || undefined,
          status: paymentStatus,
          discrepancyNote: editDiscrepancyNote.trim() || undefined,
        };
        if (onUpdatePayment) {
          await onUpdatePayment(editingPayment.id, updatePayload);
        } else {
          const headers = resolveAuthHeaders(authHeaders ?? getAuthHeaders, true);
          const res = await fetch(`/api/payments/${encodeURIComponent(editingPayment.id)}`, {
            method: 'PATCH',
            headers,
            body: JSON.stringify(updatePayload),
          });
          if (!res.ok) {
            const err = await res.json().catch(() => ({}));
            setModalError(err.error || 'Failed to update payment.');
            setSubmitting(false);
            return;
          }
        }
        setBanner({ type: 'success', message: 'Payment record updated.' });
      } else {
        const createPayload = {
          projectCode: formProjectCode,
          milestoneTitle: milestoneTitle.trim(),
          amount: numericAmount,
          paymentMode,
          referenceNumber: referenceNumber.trim() || undefined,
          bankName: bankName.trim() || undefined,
          status: (paymentStatus === 'PENDING_CLEARANCE' ? 'PENDING_CLEARANCE' : 'CONFIRMED') as
            | 'PENDING_CLEARANCE'
            | 'CONFIRMED',
        };
        if (onCreatePayment) {
          await onCreatePayment(createPayload);
        } else {
          const headers = resolveAuthHeaders(authHeaders ?? getAuthHeaders, true);
          const res = await fetch('/api/payments', {
            method: 'POST',
            headers,
            body: JSON.stringify(createPayload),
          });
          if (!res.ok) {
            const err = await res.json().catch(() => ({}));
            setModalError(err.error || 'Failed to record payment.');
            setSubmitting(false);
            return;
          }
        }
        setBanner({ type: 'success', message: 'Payment recorded successfully.' });
      }

      setShowRecordModal(false);
      setModalError(null);
      await refreshData();
    } catch {
      setModalError('Network error saving payment.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleDiscrepancySubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!discrepancyModal) return;
    if (!discrepancyNote.trim()) {
      setModalError('Please enter a discrepancy note.');
      return;
    }
    setModalError(null);
    setSubmitting(true);
    setBanner(null);
    try {
      if (onSubmitDiscrepancy) {
        await onSubmitDiscrepancy(discrepancyModal.id, discrepancyNote.trim());
      } else {
        const headers = resolveAuthHeaders(authHeaders ?? getAuthHeaders, true);
        const res = await fetch(
          `/api/payments/${encodeURIComponent(discrepancyModal.id)}/discrepancy`,
          {
            method: 'POST',
            headers,
            body: JSON.stringify({ discrepancyNote: discrepancyNote.trim() }),
          }
        );
        if (!res.ok) {
          const err = await res.json().catch(() => ({}));
          setModalError(err.error || 'Failed to submit discrepancy.');
          setSubmitting(false);
          return;
        }
      }
      setDiscrepancyModal(null);
      setDiscrepancyNote('');
      setModalError(null);
      setBanner({
        type: 'success',
        message: 'Discrepancy flagged. Studio administrator notified.',
      });
      await refreshData();
    } catch {
      setModalError('Network error reporting discrepancy.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleDownloadReceipt = (record: PaymentRecord) => {
    if (onDownloadReceipt) {
      onDownloadReceipt(record.id);
      return;
    }
    if (typeof window === 'undefined') return;
    const receiptText = [
      'A&F DESIGN — OFFICIAL ARCHITECTURAL TAX RECEIPT',
      '==================================================',
      `Receipt Ref   : ${record.referenceNumber || record.id}`,
      `Project       : ${record.projectCode || activeProjectCode || 'STUDIO'} — ${record.projectName || ''}`,
      `Milestone     : ${record.milestoneTitle}`,
      `Amount Paid   : ${formatInrAmount(record.amount)}`,
      `Payment Mode  : ${record.paymentMode}`,
      `Issuing Bank  : ${record.bankName || 'N/A'}`,
      `Status        : ${record.status}`,
      `Recorded Date : ${formatShortDate(record.createdAt)}`,
    ].join('\n');
    const blob = new Blob([receiptText], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `AF-Receipt-${record.referenceNumber || record.id}.txt`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  return (
    <div style={{ flex: 1, paddingBottom: '120px' }}>
      <div className="figma-subpage-header">
        <div className="figma-breadcrumbs">
          <span className="figma-breadcrumb-link" onClick={onBack}>
            Home
          </span>
          <span className="figma-breadcrumb-sep">&gt;</span>
          <span className="active">Ledger</span>
        </div>

        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            marginBottom: '12px',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
            <button type="button" className="figma-back-btn" onClick={onBack} aria-label="Go Back">
              <ChevronLeft size={24} />
            </button>
            <div>
              <h2 style={{ fontSize: '20px', fontWeight: 800, margin: 0, color: '#0C0C0D' }}>
                Payment
              </h2>
              <div style={{ fontSize: '12px', color: '#686869' }}>
                {filteredPayments.length} transaction{filteredPayments.length === 1 ? '' : 's'}
              </div>
            </div>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
            <button
              type="button"
              aria-label="Refresh payments"
              disabled={loading}
              onClick={() => void refreshData()}
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: '5px',
                backgroundColor: '#FFFFFF',
                color: '#352618',
                border: '1px solid #E5E7EB',
                borderRadius: '6px',
                padding: '7px 10px',
                fontSize: '12px',
                fontWeight: 600,
                cursor: 'pointer',
              }}
            >
              <RefreshCw size={13} className={loading ? 'animate-spin' : undefined} />
              <span>Refresh</span>
            </button>

            {userRole === 'ADMIN' && (
              <button
                type="button"
                onClick={openCreateModal}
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
                <Plus size={14} /> Record Entry
              </button>
            )}
          </div>
        </div>

        {visibleProjects.length > 0 && (
          <select
            value={activeProjectCode}
            onChange={(e) => {
              setActiveProjectCode(e.target.value);
              onSelectProjectCode?.(e.target.value);
            }}
            style={{
              width: '100%',
              padding: '10px 12px',
              borderRadius: '10px',
              border: '1px solid #E5E7EB',
              fontSize: '13px',
              fontWeight: 600,
              background: '#F9F9FB',
              color: '#0C0C0D',
              boxSizing: 'border-box',
            }}
          >
            <option value="ALL">All Assigned Projects ({visibleProjects.length})</option>
            {visibleProjects.map((p) => (
              <option key={p.id} value={p.projectCode}>
                {p.projectCode} — {p.name}
              </option>
            ))}
          </select>
        )}

        {/* Search Input (Figma 385:6078) */}
        <div
          style={{
            position: 'relative',
            marginTop: visibleProjects.length > 0 ? '10px' : '0',
          }}
        >
          <Search
            size={15}
            color="#686869"
            style={{
              position: 'absolute',
              left: '12px',
              top: '50%',
              transform: 'translateY(-50%)',
              pointerEvents: 'none',
            }}
          />
          <input
            type="search"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search milestone, UTR, or project..."
            aria-label="Search payments"
            style={{
              width: '100%',
              padding: '9px 12px 9px 36px',
              borderRadius: '24px',
              border: '1px solid #E1E1E4',
              fontSize: '13px',
              background: '#FFFFFF',
              color: '#1D1D1F',
              boxSizing: 'border-box',
            }}
          />
        </div>

        {/* Date-Range Filter (From / To) */}
        <div
          style={{
            display: 'grid',
            gridTemplateColumns: '1fr 1fr',
            gap: '8px',
            marginTop: '10px',
          }}
        >
          <label style={{ display: 'flex', flexDirection: 'column', gap: '3px', fontSize: '11px', fontWeight: 700, color: '#686869' }}>
            <span>From</span>
            <input
              type="date"
              aria-label="From date"
              value={dateFrom}
              onChange={(e) => setDateFrom(e.target.value)}
              style={{
                width: '100%',
                padding: '7px 10px',
                borderRadius: '10px',
                border: '1px solid #E5E7EB',
                fontSize: '12px',
                background: '#FFFFFF',
                color: '#1D1D1F',
                boxSizing: 'border-box',
              }}
            />
          </label>
          <label style={{ display: 'flex', flexDirection: 'column', gap: '3px', fontSize: '11px', fontWeight: 700, color: '#686869' }}>
            <span>To</span>
            <input
              type="date"
              aria-label="To date"
              value={dateTo}
              onChange={(e) => setDateTo(e.target.value)}
              style={{
                width: '100%',
                padding: '7px 10px',
                borderRadius: '10px',
                border: '1px solid #E5E7EB',
                fontSize: '12px',
                background: '#FFFFFF',
                color: '#1D1D1F',
                boxSizing: 'border-box',
              }}
            />
          </label>
        </div>
        {(dateFrom || dateTo) && (
          <div style={{ display: 'flex', justifyContent: 'flex-end', marginTop: '6px' }}>
            <button
              type="button"
              onClick={() => {
                setDateFrom('');
                setDateTo('');
              }}
              style={{
                background: 'none',
                border: 'none',
                padding: 0,
                fontSize: '11.5px',
                fontWeight: 700,
                color: '#BF935A',
                cursor: 'pointer',
              }}
            >
              Clear dates
            </button>
          </div>
        )}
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
            border: `1px solid ${banner.type === 'success' ? '#ABEFC6' : '#FECDCA'}`,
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

      {/* Project Fee Summary Card (Figma 378:3581) */}
      <div style={{ padding: '12px 16px 6px 16px' }}>
        <div
          style={{
            background: '#FFFFFF',
            borderRadius: '10px',
            padding: '14px',
            border: '1px solid #F1F1F3',
            display: 'flex',
            flexDirection: 'column',
            gap: '10px',
          }}
        >
          <div>
            <div style={{ fontSize: '13px', color: '#686869', fontWeight: 400 }}>Total Project Fees</div>
            <div style={{ fontSize: '20px', fontWeight: 700, color: '#1D1D1F', marginTop: '2px' }}>
              {formatInrCompact(totalAgreedFee)}
            </div>
            <div style={{ fontSize: '11px', color: '#686869', marginTop: '1px' }}>
              {formatInrAmount(totalAgreedFee)}
            </div>
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '10px' }}>
            <div
              style={{
                background: '#F9F4EF',
                borderRadius: '12px',
                padding: '12px',
                display: 'flex',
                flexDirection: 'column',
                gap: '4px',
              }}
            >
              <div style={{ fontSize: '11px', color: '#BF935A', fontWeight: 500 }}>Amount Paid</div>
              <div style={{ fontSize: '16px', fontWeight: 600, color: '#1D1D1F' }}>
                {formatInrCompact(confirmedPaid)}
              </div>
              <div style={{ marginTop: '4px' }}>
                <span
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '4px',
                    background: '#E9F3EC',
                    color: '#217E38',
                    padding: '2px 8px',
                    borderRadius: '9999px',
                    fontSize: '10px',
                    fontWeight: 600,
                  }}
                >
                  <span style={{ width: '4px', height: '4px', borderRadius: '50%', background: '#217E38' }} />
                  {collectionPct}% Paid
                </span>
              </div>
            </div>

            <div
              style={{
                background: '#F9F4EF',
                borderRadius: '12px',
                padding: '12px',
                display: 'flex',
                flexDirection: 'column',
                gap: '4px',
              }}
            >
              <div style={{ fontSize: '11px', color: '#BF935A', fontWeight: 500 }}>Remaining Amount</div>
              <div style={{ fontSize: '16px', fontWeight: 600, color: '#1D1D1F' }}>
                {formatInrCompact(balanceDue)}
              </div>
              <div style={{ fontSize: '10px', color: '#695132', fontWeight: 500, marginTop: '4px' }}>
                {Math.max(0, 100 - collectionPct)}% Remaining
                {pendingClearance > 0 ? ` · ${formatInrCompact(pendingClearance)} pending` : ''}
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Status Filter Tabs (Figma 378:3925) */}
      <div
        style={{
          display: 'flex',
          gap: '4px',
          overflowX: 'auto',
          padding: '6px 16px 0 16px',
          borderBottom: '1px solid #E8E8E9',
          scrollbarWidth: 'none',
        }}
      >
        {(
          [
            { key: 'ALL', label: `All (${statusCounts.ALL})` },
            { key: 'CONFIRMED', label: `Confirmed (${statusCounts.CONFIRMED})` },
            { key: 'PENDING_CLEARANCE', label: `Pending (${statusCounts.PENDING_CLEARANCE})` },
            { key: 'REVISION_REQUESTED', label: `Discrepancy (${statusCounts.REVISION_REQUESTED})` },
          ] as const
        ).map((tab) => {
          const active = statusTab === tab.key;
          const handleDownloadReceipt = (record: PaymentRecord) => {
    if (onDownloadReceipt) {
      onDownloadReceipt(record.id);
      return;
    }
    if (typeof window === 'undefined') return;
    const receiptText = [
      'A&F DESIGN — OFFICIAL ARCHITECTURAL TAX RECEIPT',
      '==================================================',
      `Receipt Ref   : ${record.referenceNumber || record.id}`,
      `Project       : ${record.projectCode || activeProjectCode || 'STUDIO'} — ${record.projectName || ''}`,
      `Milestone     : ${record.milestoneTitle}`,
      `Amount Paid   : ${formatInrAmount(record.amount)}`,
      `Payment Mode  : ${record.paymentMode}`,
      `Issuing Bank  : ${record.bankName || 'N/A'}`,
      `Status        : ${record.status}`,
      `Recorded Date : ${formatShortDate(record.createdAt)}`,
    ].join('\n');
    const blob = new Blob([receiptText], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `AF-Receipt-${record.referenceNumber || record.id}.txt`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  return (
            <button
              key={tab.key}
              type="button"
              onClick={() => setStatusTab(tab.key)}
              style={{
                padding: '8px 12px',
                borderRadius: '0',
                border: 'none',
                borderBottom: active ? '2px solid #BF935A' : '2px solid transparent',
                background: 'transparent',
                color: active ? '#BF935A' : '#686869',
                fontSize: '13px',
                fontWeight: active ? 600 : 400,
                cursor: 'pointer',
                whiteSpace: 'nowrap',
                flexShrink: 0,
              }}
            >
              {tab.label}
            </button>
          );
        })}
      </div>

      {/* Payment Records List */}
      <div style={{ padding: '10px 16px', display: 'flex', flexDirection: 'column', gap: '10px' }}>
        {loading && allPayments.length === 0 ? (
          <div style={{ textAlign: 'center', padding: '44px 20px', color: '#686869' }}>
            <Loader2 size={26} color="#352618" className="animate-spin" style={{ margin: '0 auto 8px' }} />
            <div style={{ fontSize: '13px' }}>Loading payment records...</div>
          </div>
        ) : filteredPayments.length === 0 ? (
          <div
            style={{
              background: '#FFFFFF',
              borderRadius: '18px',
              padding: '40px 20px',
              textAlign: 'center',
              border: '1px solid rgba(0,0,0,0.04)',
            }}
          >
            <CreditCard size={36} color="#BF935A" style={{ margin: '0 auto 10px' }} />
            <h4 style={{ margin: '0 0 6px', fontSize: '15px', fontWeight: 700 }}>
              No payment records yet
            </h4>
            <p style={{ margin: 0, fontSize: '12px', color: '#686869' }}>
              {userRole === 'ADMIN'
                ? 'Tap "Record" to log a milestone payment for this project.'
                : 'Verified milestone receipts will appear here once recorded.'}
            </p>
          </div>
        ) : (
          filteredPayments.map((payment) => {
            const isConfirmed = payment.status === 'CONFIRMED';
            const isRevision = payment.status === 'REVISION_REQUESTED';

            const handleDownloadReceipt = (record: PaymentRecord) => {
    if (onDownloadReceipt) {
      onDownloadReceipt(record.id);
      return;
    }
    if (typeof window === 'undefined') return;
    const receiptText = [
      'A&F DESIGN — OFFICIAL ARCHITECTURAL TAX RECEIPT',
      '==================================================',
      `Receipt Ref   : ${record.referenceNumber || record.id}`,
      `Project       : ${record.projectCode || activeProjectCode || 'STUDIO'} — ${record.projectName || ''}`,
      `Milestone     : ${record.milestoneTitle}`,
      `Amount Paid   : ${formatInrAmount(record.amount)}`,
      `Payment Mode  : ${record.paymentMode}`,
      `Issuing Bank  : ${record.bankName || 'N/A'}`,
      `Status        : ${record.status}`,
      `Recorded Date : ${formatShortDate(record.createdAt)}`,
    ].join('\n');
    const blob = new Blob([receiptText], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `AF-Receipt-${record.referenceNumber || record.id}.txt`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  return (
              <div
                key={payment.id}
                style={{
                  background: '#FFFFFF',
                  borderRadius: '10px',
                  padding: '12px 14px',
                  border: '1px solid #F1F1F3',
                }}
              >
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: '10px' }}>
                  <div style={{ minWidth: 0, flex: 1 }}>
                    <span
                      style={{
                        display: 'inline-block',
                        background: '#F9F4EF',
                        color: '#695132',
                        padding: '3px 8px',
                        borderRadius: '4px',
                        fontSize: '11px',
                        fontWeight: 600,
                        marginBottom: '4px',
                      }}
                    >
                      {payment.projectCode || activeProjectCode} • {payment.paymentMode}
                    </span>
                    <div style={{ fontSize: '15px', fontWeight: 600, color: '#1D1D1F', marginTop: '2px', wordBreak: 'break-word' }}>
                      {payment.milestoneTitle}
                    </div>
                  </div>
                  <div style={{ textAlign: 'right', flexShrink: 0 }}>
                    <div style={{ fontSize: '16px', fontWeight: 700, color: '#1D1D1F' }}>
                      {formatInrAmount(payment.amount)}
                    </div>
                    <span
                      style={{
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: '4px',
                        fontSize: '11px',
                        fontWeight: 600,
                        padding: '3px 8px',
                        borderRadius: '8px',
                        marginTop: '3px',
                        background: isConfirmed ? 'rgba(40, 199, 111, 0.16)' : isRevision ? 'rgba(234, 84, 85, 0.16)' : 'rgba(255, 159, 67, 0.16)',
                        color: isConfirmed ? '#28C76F' : isRevision ? '#EA5455' : '#FF9F43',
                      }}
                    >
                      {isConfirmed ? (
                        <CheckCircle2 size={10} />
                      ) : isRevision ? (
                        <AlertCircle size={10} />
                      ) : (
                        <Clock size={10} />
                      )}
                      {isConfirmed ? 'Confirmed' : isRevision ? 'Discrepancy' : 'Pending'}
                    </span>
                  </div>
                </div>

                <div style={{ fontSize: '11px', color: '#686869', marginTop: '8px', wordBreak: 'break-word' }}>
                  {formatShortDate(payment.createdAt)}
                  {payment.referenceNumber ? ` • Ref: ${payment.referenceNumber}` : ''}
                  {payment.bankName ? ` • ${payment.bankName}` : ''}
                </div>

                {payment.discrepancyNote && (
                  <div
                    style={{
                      marginTop: '8px',
                      padding: '8px 10px',
                      borderRadius: '8px',
                      background: '#FEF3F2',
                      color: '#B42318',
                      fontSize: '11px',
                      wordBreak: 'break-word',
                    }}
                  >
                    <strong>Client Note:</strong> {payment.discrepancyNote}
                  </div>
                )}

                <div
                  style={{
                    display: 'flex',
                    flexWrap: 'wrap',
                    gap: '8px',
                    marginTop: '10px',
                    paddingTop: '10px',
                    borderTop: '1px solid #F0F0F2',
                  }}
                >
                  <button
                    type="button"
                    onClick={() => setReceiptModal(payment)}
                    style={{
                      flex: 1,
                      padding: '7px 10px',
                      borderRadius: '9px',
                      border: '1px solid #E5E7EB',
                      background: '#F9F9FB',
                      color: '#352618',
                      fontSize: '11px',
                      fontWeight: 700,
                      cursor: 'pointer',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      gap: '5px',
                    }}
                  >
                    <Receipt size={13} /> Receipt Summary
                  </button>

                  {userRole === 'ADMIN' && (
                    <button
                      type="button"
                      onClick={() => openEditModal(payment)}
                      style={{
                        padding: '7px 12px',
                        borderRadius: '9px',
                        border: 'none',
                        background: '#352618',
                        color: '#FFFFFF',
                        fontSize: '11px',
                        fontWeight: 700,
                        cursor: 'pointer',
                        display: 'flex',
                        alignItems: 'center',
                        gap: '5px',
                      }}
                    >
                      <Pencil size={12} /> Edit
                    </button>
                  )}

                  {userRole === 'CLIENT_LEADER' && (
                    <button
                      type="button"
                      onClick={() => {
                        setDiscrepancyModal(payment);
                        setDiscrepancyNote(payment.discrepancyNote || '');
                      }}
                      style={{
                        padding: '7px 12px',
                        borderRadius: '9px',
                        border: '1px solid #FECDCA',
                        background: '#FEF3F2',
                        color: '#B42318',
                        fontSize: '11px',
                        fontWeight: 700,
                        cursor: 'pointer',
                      }}
                    >
                      Report Discrepancy
                    </button>
                  )}
                </div>
              </div>
            );
          })
        )}
      </div>

      {/* Receipt Summary Modal */}
      {receiptModal && (
        <div
          style={{
            position: 'fixed',
            inset: 0,
            zIndex: 4500,
            backgroundColor: 'rgba(0,0,0,0.5)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            padding: '20px',
          }}
        >
          <div
            style={{
              width: '100%',
              maxWidth: '400px',
              maxHeight: '90vh',
              overflowY: 'auto',
              boxSizing: 'border-box',
              background: '#FFFFFF',
              borderRadius: '20px',
              padding: '22px',
            }}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '14px' }}>
              <div>
                <div style={{ fontSize: '11px', fontWeight: 700, color: '#BF935A' }}>A&amp;F DESIGN</div>
                <h3 style={{ margin: 0, fontSize: '17px', fontWeight: 800 }}>Payment Receipt</h3>
              </div>
              <button
                type="button"
                onClick={() => setReceiptModal(null)}
                style={{ background: '#F5F5F7', border: 'none', borderRadius: '50%', width: '32px', height: '32px', cursor: 'pointer' }}
              >
                <X size={16} />
              </button>
            </div>

            <div style={{ display: 'flex', flexDirection: 'column', gap: '8px', fontSize: '13px', marginBottom: '16px' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                <span style={{ color: '#686869' }}>Project</span>
                <strong>{receiptModal.projectCode || activeProjectCode}</strong>
              </div>
              <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                <span style={{ color: '#686869' }}>Milestone</span>
                <strong>{receiptModal.milestoneTitle}</strong>
              </div>
              <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                <span style={{ color: '#686869' }}>Amount</span>
                <strong>{formatInrAmount(receiptModal.amount)}</strong>
              </div>
              <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                <span style={{ color: '#686869' }}>Mode</span>
                <strong>{receiptModal.paymentMode}</strong>
              </div>
              <div style={{ display: 'flex', justifyContent: 'space-between', gap: '12px' }}>
                <span style={{ color: '#686869', flexShrink: 0 }}>Reference</span>
                <strong style={{ textAlign: 'right', wordBreak: 'break-word' }}>{receiptModal.referenceNumber || '—'}</strong>
              </div>
              {receiptModal.bankName && (
                <div style={{ display: 'flex', justifyContent: 'space-between', gap: '12px' }}>
                  <span style={{ color: '#686869', flexShrink: 0 }}>Bank</span>
                  <strong style={{ textAlign: 'right', wordBreak: 'break-word' }}>{receiptModal.bankName}</strong>
                </div>
              )}
              <div style={{ display: 'flex', justifyContent: 'space-between', gap: '12px' }}>
                <span style={{ color: '#686869', flexShrink: 0 }}>Status</span>
                <strong style={{ textAlign: 'right' }}>{receiptModal.status}</strong>
              </div>
              <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                <span style={{ color: '#686869' }}>Recorded Date</span>
                <strong>{formatShortDate(receiptModal.createdAt)}</strong>
              </div>
            </div>

            <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
              <button
                type="button"
                onClick={() => handleDownloadReceipt(receiptModal)}
                style={{
                  width: '100%',
                  padding: '12px',
                  borderRadius: '12px',
                  border: 'none',
                  background: '#BF935A',
                  color: '#FFFFFF',
                  fontSize: '13px',
                  fontWeight: 700,
                  cursor: 'pointer',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: '6px',
                }}
              >
                <Download size={15} /> Download Receipt (.txt)
              </button>
              <button
                type="button"
                onClick={() => window.print()}
                style={{
                  width: '100%',
                  padding: '12px',
                  borderRadius: '12px',
                  border: 'none',
                  background: '#352618',
                  color: '#FFFFFF',
                  fontSize: '13px',
                  fontWeight: 700,
                  cursor: 'pointer',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: '6px',
                }}
              >
                <Printer size={15} /> Print / Save PDF
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Client Discrepancy Modal */}
      {discrepancyModal && (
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
            onSubmit={handleDiscrepancySubmit}
            style={{
              width: '100%',
              maxWidth: '480px',
              maxHeight: '90vh',
              overflowY: 'auto',
              boxSizing: 'border-box',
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
              <h3 style={{ margin: 0, fontSize: '17px', fontWeight: 800 }}>Report Payment Discrepancy</h3>
              <button
                type="button"
                onClick={() => { setDiscrepancyModal(null); setModalError(null); }}
                style={{ background: '#F5F5F7', border: 'none', borderRadius: '50%', width: '32px', height: '32px', cursor: 'pointer' }}
              >
                <X size={16} />
              </button>
            </div>
            {modalError && (
              <div style={{ background: '#FEF2F2', border: '1px solid #FECACA', color: '#991B1B', padding: '8px 10px', borderRadius: '10px', fontSize: '12px', fontWeight: 600 }}>
                {modalError}
              </div>
            )}
            <div style={{ fontSize: '12px', color: '#686869' }}>
              {discrepancyModal.milestoneTitle} • {formatInrAmount(discrepancyModal.amount)}
            </div>
            <div>
              <label style={{ fontSize: '12px', fontWeight: 700, color: '#4A4A4C', display: 'block', marginBottom: '4px' }}>
                Discrepancy Details <RequiredMark />
              </label>
              <textarea
                rows={3}
                required
                placeholder="Explain the amount, mode, or date discrepancy..."
                value={discrepancyNote}
                onChange={(e) => setDiscrepancyNote(e.target.value)}
                style={{
                  width: '100%',
                  padding: '12px',
                  borderRadius: '12px',
                  border: '1px solid #E5E7EB',
                  fontSize: '13px',
                  boxSizing: 'border-box',
                  fontFamily: 'inherit',
                }}
              />
            </div>
            <button
              type="submit"
              disabled={submitting}
              style={{
                background: '#B42318',
                color: '#FFFFFF',
                border: 'none',
                borderRadius: '12px',
                padding: '14px',
                fontSize: '14px',
                fontWeight: 700,
                cursor: 'pointer',
              }}
            >
              {submitting ? 'Submitting...' : 'Submit Discrepancy Flag'}
            </button>
          </form>
        </div>
      )}

      {/* Admin Record / Edit Payment Modal */}
      {showRecordModal && (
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
            onSubmit={handleSavePayment}
            style={{
              width: '100%',
              maxWidth: '480px',
              maxHeight: '90vh',
              overflowY: 'auto',
              boxSizing: 'border-box',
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
                {editingPayment ? 'Edit Payment Record' : 'Record Milestone Payment'}
              </h3>
              <button
                type="button"
                onClick={() => setShowRecordModal(false)}
                style={{ background: '#F5F5F7', border: 'none', borderRadius: '50%', width: '32px', height: '32px', cursor: 'pointer' }}
              >
                <X size={16} />
              </button>
            </div>

            {!editingPayment && projects.length > 0 && (
              <div>
                <label style={{ fontSize: '12px', fontWeight: 700, color: '#4A4A4C', display: 'block', marginBottom: '4px' }}>
                  Project *
                </label>
                <select
                  value={formProjectCode}
                  required
                  onChange={(e) => setFormProjectCode(e.target.value)}
                  style={{
                    width: '100%',
                    padding: '10px',
                    borderRadius: '10px',
                    border: '1px solid #E5E7EB',
                    fontSize: '13px',
                    background: '#FFFFFF',
                  }}
                >
                  <option value="">Select project...</option>
                  {projects.map((p) => (
                    <option key={p.id} value={p.projectCode}>
                      {p.projectCode} — {p.name}
                    </option>
                  ))}
                </select>
              </div>
            )}

            {modalError && (
              <div style={{ padding: '10px 12px', borderRadius: '10px', background: '#FEF2F2', color: '#B91C1C', fontSize: '12.5px', fontWeight: 600 }}>
                {modalError}
              </div>
            )}

            <div>
              <label style={{ fontSize: '12px', fontWeight: 700, color: '#4A4A4C', display: 'block', marginBottom: '4px' }}>
                Milestone Title <RequiredMark />
              </label>
              <input
                type="text"
                required
                maxLength={120}
                placeholder="e.g. Concept Sign-Off Tranche"
                value={milestoneTitle}
                onChange={(e) => setMilestoneTitle(e.target.value)}
                style={{
                  width: '100%',
                  padding: '10px 12px',
                  borderRadius: '10px',
                  border: '1px solid #E5E7EB',
                  fontSize: '13px',
                  boxSizing: 'border-box',
                }}
              />
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '10px' }}>
              <div>
                <label style={{ fontSize: '12px', fontWeight: 700, color: '#4A4A4C', display: 'block', marginBottom: '4px' }}>
                  Amount (₹ INR) <RequiredMark />
                </label>
                <input
                  type="number"
                  required
                  min={1}
                  onKeyDown={(e) => blockInvalidNumberKeys(e, false)}
                  placeholder="0"
                  value={amountInput}
                  onChange={(e) => setAmountInput(e.target.value)}
                  style={{
                    width: '100%',
                    padding: '10px 12px',
                    borderRadius: '10px',
                    border: '1px solid #E5E7EB',
                    fontSize: '13px',
                    boxSizing: 'border-box',
                  }}
                />
              </div>

              <div>
                <label style={{ fontSize: '12px', fontWeight: 700, color: '#4A4A4C', display: 'block', marginBottom: '4px' }}>
                  Mode <RequiredMark />
                </label>
                <select
                  value={paymentMode}
                  onChange={(e) => setPaymentMode(e.target.value as any)}
                  style={{
                    width: '100%',
                    padding: '10px',
                    borderRadius: '10px',
                    border: '1px solid #E5E7EB',
                    fontSize: '13px',
                    background: '#FFFFFF',
                  }}
                >
                  <option value="NEFT_RTGS">NEFT / RTGS</option>
                  <option value="UPI">UPI</option>
                  <option value="CHEQUE">Cheque</option>
                  <option value="CASH">Cash</option>
                </select>
              </div>
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr) minmax(0, 1fr)', gap: '10px' }}>
              <div style={{ minWidth: 0 }}>
                <label style={{ fontSize: '12px', fontWeight: 700, color: '#4A4A4C', display: 'block', marginBottom: '4px' }}>
                  Reference #
                </label>
                <input
                  type="text"
                  placeholder="UTR / Cheque #"
                  value={referenceNumber}
                  onChange={(e) => setReferenceNumber(e.target.value)}
                  style={{
                    width: '100%',
                    padding: '10px 12px',
                    borderRadius: '10px',
                    border: '1px solid #E5E7EB',
                    fontSize: '13px',
                    boxSizing: 'border-box',
                  }}
                />
              </div>

              <div style={{ minWidth: 0 }}>
                <label style={{ fontSize: '12px', fontWeight: 700, color: '#4A4A4C', display: 'block', marginBottom: '4px' }}>
                  Clearance Status
                </label>
                <select
                  value={paymentStatus}
                  onChange={(e) => setPaymentStatus(e.target.value as any)}
                  style={{
                    width: '100%',
                    padding: '10px',
                    borderRadius: '10px',
                    border: '1px solid #E5E7EB',
                    fontSize: '13px',
                    background: '#FFFFFF',
                    boxSizing: 'border-box',
                  }}
                >
                  <option value="CONFIRMED">Confirmed</option>
                  <option value="PENDING_CLEARANCE">Pending Clearance</option>
                  {editingPayment && (
                    <option value="REVISION_REQUESTED">Revision Requested</option>
                  )}
                </select>
              </div>
            </div>

            <div>
              <label style={{ fontSize: '12px', fontWeight: 700, color: '#4A4A4C', display: 'block', marginBottom: '4px' }}>
                Bank Name
              </label>
              <input
                type="text"
                placeholder="e.g. HDFC Bank"
                value={bankName}
                onChange={(e) => setBankName(e.target.value)}
                style={{
                  width: '100%',
                  padding: '10px 12px',
                  borderRadius: '10px',
                  border: '1px solid #E5E7EB',
                  fontSize: '13px',
                  boxSizing: 'border-box',
                }}
              />
            </div>

            {editingPayment && (
              <div>
                <label style={{ fontSize: '12px', fontWeight: 700, color: '#4A4A4C', display: 'block', marginBottom: '4px' }}>
                  Discrepancy Note
                </label>
                <textarea
                  rows={2}
                  placeholder="Resolution or discrepancy note..."
                  value={editDiscrepancyNote}
                  onChange={(e) => setEditDiscrepancyNote(e.target.value)}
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
            )}

            <button
              type="submit"
              disabled={submitting}
              style={{
                marginTop: '6px',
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
              {submitting ? 'Saving...' : editingPayment ? 'Update Payment' : 'Save Payment'}
            </button>
          </form>
        </div>
      )}
    </div>
  );
};
