import React, { useState, useEffect, useRef, useCallback } from 'react';
import { RequiredMark } from '../common/RequiredMark';
import { blockInvalidNumberKeys, PROJECT_CODE_REGEX, sanitizeProjectCodeInput } from '../../utils/validation';
import { useRealtimeSync } from '../../hooks/useRealtimeSync';
import { isClientViewerLikeRole } from '../../utils/roleLabels';
import { Upload, X, Search, CheckCircle2, AlertCircle } from 'lucide-react';
import './desktop.css';

export interface DesktopCreateProjectViewProps {
  onCancel: () => void;
  onProjectCreated: () => void;
  authHeaders: Record<string, string>;
}

interface ClientUserOption {
  id: string;
  fullName: string;
  role: string;
  username: string;
}

const PROJECT_CATEGORIES = [
  'Residential Villa',
  'Commercial Complex',
  'Hospitality / Resort',
  'Corporate Interior',
  'Retail & Showroom',
  'Institutional',
];

function generateProjectCode(name: string): string {
  const clean = name
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9\s]/g, '')
    .split(/\s+/)
    .filter(Boolean);
  if (clean.length === 0) return '';
  const prefix = clean
    .slice(0, 2)
    .map((w) => w.slice(0, 3))
    .join('');
  return `AF-${prefix.slice(0, 6)}`;
}

export const DesktopCreateProjectView: React.FC<DesktopCreateProjectViewProps> = ({
  onCancel,
  onProjectCreated,
  authHeaders,
}) => {
  const [projectName, setProjectName] = useState('');
  const [projectCode, setProjectCode] = useState('');
  const [codeManuallyEdited, setCodeManuallyEdited] = useState(false);
  const [category, setCategory] = useState('');
  const [siteLocation, setSiteLocation] = useState('');
  const [description, setDescription] = useState('');
  const [totalAgreedFee, setTotalAgreedFee] = useState('');
  const [advancePaymentReceived, setAdvancePaymentReceived] = useState('');
  const [allowClientDownloads, setAllowClientDownloads] = useState<'VIEW_AND_DOWNLOAD' | 'VIEW_ONLY'>('VIEW_AND_DOWNLOAD');
  const [showPricingClientLeader, setShowPricingClientLeader] = useState(true);
  const [showPricingClientViewer, setShowPricingClientViewer] = useState(false);
  const [allowClientMeetings, setAllowClientMeetings] = useState(true);

  const [clients, setClients] = useState<ClientUserOption[]>([]);
  const [clientSearch, setClientSearch] = useState('');
  const [selectedClientIds, setSelectedClientIds] = useState<string[]>([]);

  const [coverPreview, setCoverPreview] = useState<string | null>(null);
  const [coverFileName, setCoverFileName] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  const loadClients = useCallback(async () => {
    try {
      const r = await fetch('/api/auth/users', { headers: authHeaders });
      const data = r.ok ? await r.json() : null;
      if (!data?.users) return;
      const clientRows = (data.users as any[]).filter(
        (u) =>
          (u.role === 'CLIENT_LEADER' || isClientViewerLikeRole(u.role)) &&
          u.status === 'ACTIVE'
      );
      setClients(clientRows);
    } catch {
      // Ignore transient fetch errors
    }
  }, [authHeaders]);

  useEffect(() => {
    void loadClients();
  }, [loadClients]);

  useRealtimeSync(['users'], () => {
    void loadClients();
  });

  const handleNameChange = (val: string) => {
    setProjectName(val);
    if (!codeManuallyEdited) {
      setProjectCode(generateProjectCode(val));
    }
  };

  const handleCoverSelect = (file: File | null) => {
    if (!file) return;
    if (file.size > 2 * 1024 * 1024) {
      setErrorMsg('Cover image must be under 2 MB.');
      return;
    }
    const ext = `.${file.name.split('.').pop()?.toLowerCase() || ''}`;
    if (!['.png', '.jpg', '.jpeg', '.svg', '.webp'].includes(ext)) {
      setErrorMsg('Cover image must be PNG, JPG, SVG, or WebP.');
      return;
    }
    setErrorMsg(null);
    setCoverFileName(file.name);
    const reader = new FileReader();
    reader.onload = () => setCoverPreview(String(reader.result || ''));
    reader.readAsDataURL(file);
  };

  const filteredClients = clients.filter((c) => {
    if (selectedClientIds.includes(c.id)) return false;
    const q = clientSearch.trim().toLowerCase();
    if (!q) return true;
    return (
      c.fullName.toLowerCase().includes(q) ||
      c.username.toLowerCase().includes(q)
    );
  });

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const finalName = projectName.trim();
    const finalCode = (projectCode.trim() || generateProjectCode(finalName)).toUpperCase();
    if (!finalName || !finalCode) {
      setErrorMsg('Project Name and Project Code are required.');
      return;
    }
    if (!PROJECT_CODE_REGEX.test(finalCode)) {
      setErrorMsg('Project Code must be 2–32 characters (letters, numbers, - or _ only).');
      return;
    }
    if (!category) {
      setErrorMsg('Please select a Project Category.');
      return;
    }
    if (!siteLocation.trim()) {
      setErrorMsg('Site Location is required.');
      return;
    }
    const feeNum = Number(totalAgreedFee) || 0;
    const advNum = Number(advancePaymentReceived) || 0;
    if (feeNum < 0 || advNum < 0) {
      setErrorMsg('Fee amounts cannot be negative.');
      return;
    }
    if (advNum > feeNum) {
      setErrorMsg('Advance payment received cannot exceed total agreed fee.');
      return;
    }

    setSubmitting(true);
    setErrorMsg(null);
    setSuccessMsg(null);

    try {
      const res = await fetch('/api/projects', {
        method: 'POST',
        headers: authHeaders,
        body: JSON.stringify({
          projectCode: finalCode,
          name: finalName,
          category,
          siteLocation: siteLocation.trim() || 'Studio HQ',
          totalAgreedFee: Number(totalAgreedFee) || 0,
          advancePaymentReceived: Number(advancePaymentReceived) || 0,
          allowClientDownloads,
          showPricingClientLeader,
          showPricingClientViewer,
          allowClientMeetings,
        }),
      });

      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setErrorMsg(data.error || 'Failed to create project.');
        setSubmitting(false);
        return;
      }

      const createdProjectId = data.project?.id || data.id;
      if (createdProjectId && selectedClientIds.length > 0) {
        await Promise.allSettled(
          selectedClientIds.map((clientId) =>
            fetch(`/api/auth/users/${clientId}/assignments`, {
              method: 'PUT',
              headers: authHeaders,
              body: JSON.stringify({ projectIds: [createdProjectId], merge: true }),
            })
          )
        );
      }

      setSuccessMsg(`Project "${finalName}" created with 16 standard architecture folders.`);
      setTimeout(() => {
        onProjectCreated();
      }, 450);
    } catch {
      setErrorMsg('Network error creating project. Please try again.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div data-testid="desktop-create-project-view" style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
      {/* Breadcrumb */}
      <div style={{ display: 'flex', alignItems: 'center', gap: '8px', fontSize: '13px', color: '#686869' }}>
        <button
          type="button"
          onClick={onCancel}
          style={{
            background: 'none',
            border: 'none',
            padding: 0,
            color: '#686869',
            fontWeight: 500,
            cursor: 'pointer',
          }}
        >
          Projects
        </button>
        <span>&gt;</span>
        <span style={{ color: '#1D1D1F', fontWeight: 600 }}>New Project</span>
      </div>

      {errorMsg && (
        <div
          style={{
            padding: '12px 16px',
            borderRadius: '10px',
            background: '#FEF3F2',
            border: '1px solid #FECDCA',
            color: '#B42318',
            fontSize: '13px',
            fontWeight: 600,
            display: 'flex',
            alignItems: 'center',
            gap: '8px',
          }}
        >
          <AlertCircle size={16} />
          <span>{errorMsg}</span>
        </div>
      )}

      {successMsg && (
        <div
          style={{
            padding: '12px 16px',
            borderRadius: '10px',
            background: '#ECFDF3',
            border: '1px solid #A6F4C5',
            color: '#027A48',
            fontSize: '13px',
            fontWeight: 600,
            display: 'flex',
            alignItems: 'center',
            gap: '8px',
          }}
        >
          <CheckCircle2 size={16} />
          <span>{successMsg}</span>
        </div>
      )}

      {/* Main 2-Column Figma Card */}
      <form
        onSubmit={handleSubmit}
        style={{
          background: '#FFFFFF',
          border: '1px solid #EAE7E3',
          borderRadius: '16px',
          overflow: 'hidden',
          boxShadow: 'var(--desk-shadow-card)',
        }}
      >
        <div
          style={{
            display: 'flex',
            flexDirection: 'column',
          }}
        >
          {/* Left Main Form */}
          <div style={{ padding: '16px 22px', display: 'flex', flexDirection: 'column', gap: '14px' }}>
            {/* Section 01: Project Information */}
            <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  borderBottom: '1px solid #F2EFEA',
                  paddingBottom: '6px',
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: '8px', fontSize: '15px', fontWeight: 700, color: '#1D1D1F' }}>
                  <span style={{ fontSize: '12px', fontWeight: 700, color: '#BF935A' }}>01</span>
                  <span>Project Information</span>
                </div>
                <span style={{ fontSize: '12px', color: '#86868B' }}>Define the essentials</span>
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '16px' }}>
                <div className="desk-form-group" style={{ marginBottom: 0 }}>
                  <label>Project Name <RequiredMark /></label>
                  <input
                    type="text"
                    className="desk-form-input"
                    placeholder="e.g. Northside Office Renovation"
                    maxLength={120}
                    value={projectName}
                    onChange={(e) => handleNameChange(e.target.value)}
                    required
                    data-testid="create-project-name-input"
                  />
                </div>
                <div className="desk-form-group" style={{ marginBottom: 0 }}>
                  <label>Project Code <RequiredMark /></label>
                  <input
                    type="text"
                    className="desk-form-input"
                    placeholder="Auto-generated after creation"
                    maxLength={32}
                    value={projectCode}
                    onChange={(e) => {
                      setCodeManuallyEdited(true);
                      setProjectCode(sanitizeProjectCodeInput(e.target.value));
                    }}
                    style={{ background: '#F9F9FB' }}
                    data-testid="create-project-code-input"
                  />
                </div>
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '16px' }}>
                <div className="desk-form-group" style={{ marginBottom: 0 }}>
                  <label>Category <RequiredMark /></label>
                  <select
                    className="desk-form-select"
                    value={category}
                    onChange={(e) => setCategory(e.target.value)}
                    required
                    data-testid="create-project-category-select"
                  >
                    <option value="">Select Project Category</option>
                    {PROJECT_CATEGORIES.map((cat) => (
                      <option key={cat} value={cat}>
                        {cat}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="desk-form-group" style={{ marginBottom: 0 }}>
                  <label>Site Location <RequiredMark /></label>
                  <input
                    type="text"
                    className="desk-form-input"
                    placeholder="e.g. Ahmedabad, Gujarat"
                    maxLength={200}
                    value={siteLocation}
                    onChange={(e) => setSiteLocation(e.target.value)}
                    required
                    data-testid="create-project-location-input"
                  />
                </div>
              </div>

              <div className="desk-form-group" style={{ marginBottom: 0 }}>
                <label>Project Description</label>
                <textarea
                  className="desk-form-textarea"
                  rows={2}
                  placeholder="Outline the project vision, scope, and key objectives..."
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                />
              </div>
            </div>

            {/* Section 02: Finance & Client */}
            <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  borderBottom: '1px solid #F2EFEA',
                  paddingBottom: '6px',
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: '8px', fontSize: '15px', fontWeight: 700, color: '#1D1D1F' }}>
                  <span style={{ fontSize: '12px', fontWeight: 700, color: '#BF935A' }}>02</span>
                  <span>Finance &amp; Client</span>
                </div>
                <span style={{ fontSize: '12px', color: '#86868B' }}>Plan the starting point</span>
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '16px' }}>
                <div className="desk-form-group" style={{ marginBottom: 0 }}>
                  <label>Total Project Fees (₹)</label>
                  <input
                    type="number"
                    min={0}
                    onKeyDown={(e) => blockInvalidNumberKeys(e, false)}
                    className="desk-form-input"
                    placeholder="Enter Amount"
                    value={totalAgreedFee}
                    onChange={(e) => setTotalAgreedFee(e.target.value)}
                    data-testid="create-project-fee-input"
                  />
                </div>
                <div className="desk-form-group" style={{ marginBottom: 0 }}>
                  <label>Advance Payment Received (₹)</label>
                  <input
                    type="number"
                    min={0}
                    onKeyDown={(e) => blockInvalidNumberKeys(e, false)}
                    className="desk-form-input"
                    placeholder="Enter Amount"
                    value={advancePaymentReceived}
                    onChange={(e) => setAdvancePaymentReceived(e.target.value)}
                    data-testid="create-project-advance-input"
                  />
                </div>
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '16px', alignItems: 'start' }}>
                <div className="desk-form-group" style={{ marginBottom: 0 }}>
                  <label>Assigned Clients</label>
                  <div style={{ position: 'relative' }}>
                    <Search
                      size={14}
                      style={{
                        position: 'absolute',
                        left: '10px',
                        top: '50%',
                        transform: 'translateY(-50%)',
                        color: '#86868B',
                      }}
                    />
                    <input
                      type="text"
                      className="desk-form-input"
                      style={{ paddingLeft: '30px' }}
                      placeholder="Search clients..."
                      value={clientSearch}
                      onChange={(e) => setClientSearch(e.target.value)}
                    />
                  </div>
                  {clientSearch.trim() && filteredClients.length > 0 && (
                    <div
                      style={{
                        marginTop: '6px',
                        border: '1px solid #EAE7E3',
                        borderRadius: '10px',
                        maxHeight: '120px',
                        overflowY: 'auto',
                        background: '#FFFFFF',
                      }}
                    >
                      {filteredClients.map((c) => (
                        <button
                          key={c.id}
                          type="button"
                          onClick={() => {
                            setSelectedClientIds((prev) => [...prev, c.id]);
                            setClientSearch('');
                          }}
                          style={{
                            width: '100%',
                            padding: '8px 10px',
                            border: 'none',
                            background: 'transparent',
                            textAlign: 'left',
                            fontSize: '12.5px',
                            cursor: 'pointer',
                            display: 'flex',
                            justifyContent: 'space-between',
                          }}
                        >
                          <span style={{ fontWeight: 600 }}>{c.fullName}</span>
                          <span style={{ color: '#86868B', fontSize: '11px' }}>{c.role}</span>
                        </button>
                      ))}
                    </div>
                  )}
                  {selectedClientIds.length > 0 && (
                    <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px', marginTop: '8px' }}>
                      {selectedClientIds.map((id) => {
                        const c = clients.find((x) => x.id === id);
                        if (!c) return null;
                        return (
                          <span
                            key={id}
                            style={{
                              display: 'inline-flex',
                              alignItems: 'center',
                              gap: '6px',
                              padding: '5px 10px',
                              borderRadius: '999px',
                              background: '#FAF8F5',
                              border: '1px solid #EAE7E3',
                              fontSize: '12.5px',
                              fontWeight: 600,
                              color: '#1D1D1F',
                            }}
                          >
                            {c.fullName}
                            <button
                              type="button"
                              onClick={() => setSelectedClientIds((prev) => prev.filter((x) => x !== id))}
                              style={{ background: 'none', border: 'none', cursor: 'pointer', padding: 0, display: 'inline-flex' }}
                            >
                              <X size={13} />
                            </button>
                          </span>
                        );
                      })}
                    </div>
                  )}
                </div>

                <div className="desk-form-group" style={{ marginBottom: 0 }}>
                  <label>Pricing Visibility</label>
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '8px', marginTop: '6px' }}>
                    <label style={{ display: 'flex', alignItems: 'center', gap: '8px', fontSize: '13px', fontWeight: 500, cursor: 'pointer' }}>
                      <input
                        type="checkbox"
                        checked={showPricingClientLeader}
                        onChange={(e) => setShowPricingClientLeader(e.target.checked)}
                      />
                      <span>Client Leader</span>
                    </label>
                    <label style={{ display: 'flex', alignItems: 'center', gap: '8px', fontSize: '13px', fontWeight: 500, cursor: 'pointer' }}>
                      <input
                        type="checkbox"
                        checked={showPricingClientViewer}
                        onChange={(e) => setShowPricingClientViewer(e.target.checked)}
                      />
                      <span>Client Viewer</span>
                    </label>
                  </div>
                </div>
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '16px', alignItems: 'center' }}>
                <div className="desk-form-group" style={{ marginBottom: 0 }}>
                  <label>Client Drawing Download Policy</label>
                  <select
                    className="desk-form-select"
                    value={allowClientDownloads}
                    onChange={(e) => setAllowClientDownloads(e.target.value as 'VIEW_AND_DOWNLOAD' | 'VIEW_ONLY')}
                    data-testid="create-project-download-policy-select"
                  >
                    <option value="VIEW_AND_DOWNLOAD">Clients can View &amp; Download Sheets</option>
                    <option value="VIEW_ONLY">View Only — No Downloads</option>
                  </select>
                </div>
                <div className="desk-form-group" style={{ marginBottom: 0 }}>
                  <label>Client Meetings</label>
                  <label style={{ display: 'flex', alignItems: 'center', gap: '8px', fontSize: '13px', fontWeight: 500, cursor: 'pointer', marginTop: '6px' }}>
                    <input
                      type="checkbox"
                      checked={allowClientMeetings}
                      onChange={(e) => setAllowClientMeetings(e.target.checked)}
                      data-testid="create-project-allow-meetings-checkbox"
                    />
                    <span>Allow Client Meeting Requests</span>
                  </label>
                </div>
              </div>
            </div>

            <div style={{ fontSize: '11.5px', color: '#86868B', paddingTop: '6px', borderTop: '1px solid #F2EFEA' }}>
              Your project code will be assigned automatically if not customized, along with 16 standard architecture folders.
            </div>
            {/* Bottom Action Buttons */}
            <div
              style={{
                display: 'flex',
                gap: '10px',
                justifyContent: 'flex-end',
                paddingTop: '12px',
                borderTop: '1px solid #F2EFEA',
              }}
            >
              <button
                type="button"
                onClick={onCancel}
                className="desk-btn desk-btn-secondary"
                disabled={submitting}
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={submitting}
                data-testid="desktop-create-project-submit-btn"
                style={{
                  background: '#BF935A',
                  color: '#FFFFFF',
                  border: 'none',
                  borderRadius: '10px',
                  padding: '9px 18px',
                  fontSize: '13.5px',
                  fontWeight: 600,
                  cursor: submitting ? 'not-allowed' : 'pointer',
                  opacity: submitting ? 0.7 : 1,
                }}
              >
                {submitting ? 'Creating...' : 'Create Project'}
              </button>
            </div>
          </div>
        </div>
      </form>
    </div>
  );
};
