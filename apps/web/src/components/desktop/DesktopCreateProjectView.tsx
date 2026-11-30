import React, { useState, useEffect, useRef } from 'react';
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
  const [showPricingClientLeader, setShowPricingClientLeader] = useState(true);
  const [showPricingClientViewer, setShowPricingClientViewer] = useState(false);

  const [clients, setClients] = useState<ClientUserOption[]>([]);
  const [clientSearch, setClientSearch] = useState('');
  const [selectedClientIds, setSelectedClientIds] = useState<string[]>([]);

  const [coverPreview, setCoverPreview] = useState<string | null>(null);
  const [coverFileName, setCoverFileName] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    fetch('/api/auth/users', { headers: authHeaders })
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (!active || !data?.users) return;
        const clientRows = (data.users as any[]).filter(
          (u) =>
            (u.role === 'CLIENT_LEADER' || u.role === 'CLIENT_VIEWER') &&
            u.status === 'ACTIVE'
        );
        setClients(clientRows);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [authHeaders]);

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
    if (!category) {
      setErrorMsg('Please select a Project Category.');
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
          allowClientDownloads: 'VIEW_AND_DOWNLOAD',
          showPricingClientLeader,
          showPricingClientViewer,
          allowClientMeetings: true,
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
    <div data-testid="desktop-create-project-view" style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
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
            display: 'grid',
            gridTemplateColumns: 'minmax(0, 1fr) 320px',
          }}
        >
          {/* Left Main Form */}
          <div style={{ padding: '24px 28px', display: 'flex', flexDirection: 'column', gap: '24px' }}>
            {/* Section 01: Project Information */}
            <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  borderBottom: '1px solid #F2EFEA',
                  paddingBottom: '10px',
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
                  <label>Project Name *</label>
                  <input
                    type="text"
                    className="desk-form-input"
                    placeholder="e.g. Northside Office Renovation"
                    value={projectName}
                    onChange={(e) => handleNameChange(e.target.value)}
                    required
                    data-testid="create-project-name-input"
                  />
                </div>
                <div className="desk-form-group" style={{ marginBottom: 0 }}>
                  <label>Project Code *</label>
                  <input
                    type="text"
                    className="desk-form-input"
                    placeholder="Auto-generated after creation"
                    value={projectCode}
                    onChange={(e) => {
                      setCodeManuallyEdited(true);
                      setProjectCode(e.target.value.toUpperCase());
                    }}
                    style={{ background: '#F9F9FB' }}
                    data-testid="create-project-code-input"
                  />
                </div>
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '16px' }}>
                <div className="desk-form-group" style={{ marginBottom: 0 }}>
                  <label>Category *</label>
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
                  <label>Site Location</label>
                  <input
                    type="text"
                    className="desk-form-input"
                    placeholder="e.g. Ahmedabad, Gujarat"
                    value={siteLocation}
                    onChange={(e) => setSiteLocation(e.target.value)}
                    data-testid="create-project-location-input"
                  />
                </div>
              </div>

              <div className="desk-form-group" style={{ marginBottom: 0 }}>
                <label>Project Description</label>
                <textarea
                  className="desk-form-textarea"
                  rows={3}
                  placeholder="Outline the project vision, scope, and key objectives..."
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                />
                <div style={{ fontSize: '11.5px', color: '#86868B', marginTop: '4px' }}>
                  A short brief helps your team understand what you&apos;re building.
                </div>
              </div>
            </div>

            {/* Section 02: Finance & Client */}
            <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  borderBottom: '1px solid #F2EFEA',
                  paddingBottom: '10px',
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
            </div>

            <div style={{ fontSize: '11.5px', color: '#86868B', paddingTop: '6px', borderTop: '1px solid #F2EFEA' }}>
              Your project code will be assigned automatically if not customized, along with 16 standard architecture folders.
            </div>
          </div>

          {/* Right Cover Image Panel (Figma Project Identity) */}
          <div
            style={{
              background: '#FAF7F2',
              borderLeft: '1px solid #EAE7E3',
              padding: '24px 22px',
              display: 'flex',
              flexDirection: 'column',
              justifyContent: 'space-between',
              gap: '20px',
            }}
          >
            <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
              <div style={{ fontSize: '11px', fontWeight: 700, letterSpacing: '0.8px', color: '#9E743F', textTransform: 'uppercase' }}>
                Project Identity
              </div>
              <div>
                <h3 style={{ margin: 0, fontSize: '17px', fontWeight: 700, color: '#1D1D1F' }}>Cover Image</h3>
                <p style={{ margin: '4px 0 0', fontSize: '12px', color: '#686869', lineHeight: 1.45 }}>
                  Give your project a visual identity with a render, photograph, or concept sketch.
                </p>
              </div>

              <input
                ref={fileInputRef}
                type="file"
                accept=".png,.jpg,.jpeg,.svg,.webp"
                style={{ display: 'none' }}
                onChange={(e) => handleCoverSelect(e.target.files?.[0] || null)}
              />

              <div
                onClick={() => fileInputRef.current?.click()}
                style={{
                  border: '1.5px dashed #D9D0C3',
                  borderRadius: '14px',
                  background: '#FFFFFF',
                  padding: coverPreview ? '10px' : '28px 16px',
                  display: 'flex',
                  flexDirection: 'column',
                  alignItems: 'center',
                  justifyContent: 'center',
                  textAlign: 'center',
                  gap: '8px',
                  cursor: 'pointer',
                  minHeight: '190px',
                }}
              >
                {coverPreview ? (
                  <>
                    <img
                      src={coverPreview}
                      alt={coverFileName || 'Project Cover'}
                      style={{ width: '100%', height: '140px', objectFit: 'cover', borderRadius: '10px' }}
                    />
                    <span style={{ fontSize: '11.5px', color: '#686869', fontWeight: 600 }}>
                      {coverFileName} (Click to change)
                    </span>
                  </>
                ) : (
                  <>
                    <div
                      style={{
                        width: '38px',
                        height: '38px',
                        borderRadius: '50%',
                        background: '#FAF7F2',
                        border: '1px solid #EAE4DA',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        color: '#9E743F',
                      }}
                    >
                      <Upload size={17} />
                    </div>
                    <div style={{ fontSize: '13px', fontWeight: 700, color: '#1D1D1F' }}>Upload Project Image</div>
                    <div style={{ fontSize: '11.5px', color: '#86868B' }}>Drag and drop, or browse files</div>
                    <span
                      style={{
                        marginTop: '4px',
                        padding: '6px 14px',
                        borderRadius: '8px',
                        border: '1px solid #E5DFD5',
                        background: '#FFFFFF',
                        fontSize: '12px',
                        fontWeight: 600,
                        color: '#1D1D1F',
                      }}
                    >
                      Choose Image
                    </span>
                    <div style={{ fontSize: '11px', color: '#9E9EA4', marginTop: '2px' }}>PNG, JPG up to 2 MB</div>
                  </>
                )}
              </div>

              <div style={{ paddingTop: '6px', borderTop: '1px solid #EAE4DA' }}>
                <div style={{ fontSize: '12px', fontWeight: 700, color: '#1D1D1F' }}>A considered first impression</div>
                <div style={{ fontSize: '11.5px', color: '#86868B', marginTop: '3px', lineHeight: 1.45 }}>
                  Your cover appears in the project directory and overview. A landscape image works best.
                </div>
              </div>
            </div>

            {/* Bottom Action Buttons */}
            <div style={{ display: 'flex', gap: '10px', justifyContent: 'flex-end', paddingTop: '10px' }}>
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
