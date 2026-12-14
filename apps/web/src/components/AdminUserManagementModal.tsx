import React, { useState, useEffect } from 'react';
import { UserPlus, X, CheckCircle2, AlertCircle, Shield, Users, Copy, Check, Eye, EyeOff } from 'lucide-react';
import { useAuth, UserRole } from '../context/AuthContext';
import { formatUserRoleLabel, isClientViewerLikeRole } from '../utils/roleLabels';
import { RequiredMark } from './common/RequiredMark';
import { IndianPhoneInput } from './common/IndianPhoneInput';
import { formatIndianE164, INDIAN_MOBILE_ERROR, isValidIndianTenDigits } from '../utils/phone';
import { sanitizeUsernameInput, USERNAME_REGEX } from '../utils/validation';

interface UserRecord {
  id: string;
  username: string;
  fullName: string;
  role: UserRole;
  mobile: string;
  email?: string;
  status: string;
  setupToken?: string;
  assignedProjects?: { id: string; projectCode: string; name: string }[];
}

interface ProjectOption {
  id: string;
  projectCode: string;
  name: string;
}

interface AdminUserManagementModalProps {
  isOpen: boolean;
  onClose: () => void;
}

export const AdminUserManagementModal: React.FC<AdminUserManagementModalProps> = ({ isOpen, onClose }) => {
  const { token } = useAuth();
  const [users, setUsers] = useState<UserRecord[]>([]);
  const [projects, setProjects] = useState<ProjectOption[]>([]);
  const [isLoading, setIsLoading] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; message: string } | null>(null);
  const [inviteResult, setInviteResult] = useState<{ setupLink: string; template: string } | null>(null);
  const [copied, setCopied] = useState(false);

  // Form state
  const [fullName, setFullName] = useState('');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [role, setRole] = useState<UserRole>('STAFF');
  const [mobile, setMobile] = useState('');
  const [selectedProjects, setSelectedProjects] = useState<string[]>([]);

  const authToken = token || (typeof window !== 'undefined' ? localStorage.getItem('pronex_auth_token') : '');

  const fetchUsers = async () => {
    try {
      const res = await fetch('/api/auth/users', {
        headers: { Authorization: `Bearer ${authToken}` },
      });
      if (res.ok) {
        const data = await res.json();
        setUsers(data.users || []);
      }
    } catch (e) {
      console.error('Failed to fetch user list', e);
    }
  };

  const fetchProjects = async () => {
    try {
      const res = await fetch('/api/projects', {
        headers: { Authorization: `Bearer ${authToken}` },
      });
      if (res.ok) {
        const data = await res.json();
        setProjects(data || []);
      }
    } catch (e) {
      console.error('Failed to fetch projects', e);
    }
  };

  useEffect(() => {
    if (isOpen) {
      fetchUsers();
      fetchProjects();
      setFeedback(null);
      setInviteResult(null);
    } else {
      setFullName('');
      setUsername('');
      setRole('STAFF');
      setMobile('');
      setPassword('');
      setSelectedProjects([]);
    }
  }, [isOpen]);

  if (!isOpen) return null;

  const toggleProjectSelection = (projectId: string) => {
    setSelectedProjects(prev =>
      prev.includes(projectId) ? prev.filter(id => id !== projectId) : [...prev, projectId]
    );
  };

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!fullName.trim() || fullName.trim().length < 2) {
      setFeedback({ type: 'error', message: 'Full Name must be at least 2 characters.' });
      return;
    }
    if (!isValidIndianTenDigits(mobile)) {
      setFeedback({ type: 'error', message: INDIAN_MOBILE_ERROR });
      return;
    }
    const cleanUsername = username.trim().toLowerCase();
    if (cleanUsername && !USERNAME_REGEX.test(cleanUsername)) {
      setFeedback({
        type: 'error',
        message: 'Username must be 2–40 characters (letters, numbers, ., _, - only).',
      });
      return;
    }
    if (password && (password.length < 8 || /\s/.test(password))) {
      setFeedback({
        type: 'error',
        message: 'Password must be at least 8 characters with no spaces.',
      });
      return;
    }

    setIsLoading(true);
    setFeedback(null);
    setInviteResult(null);

    try {
      const res = await fetch('/api/auth/users', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${authToken}`,
        },
        body: JSON.stringify({
          username: cleanUsername || undefined,
          password: password || undefined,
          fullName: fullName.trim(),
          role,
          mobile: formatIndianE164(mobile),
          assignedProjectIds: role === 'STAFF' || role === 'CLIENT_LEADER' || isClientViewerLikeRole(role) ? selectedProjects : [],
        }),
      });

      const data = await res.json();
      if (!res.ok) {
        setFeedback({ type: 'error', message: data.error || 'Failed to onboard user.' });
        return;
      }

      setFeedback({
        type: 'success',
        message: `User '${data.user.fullName}' (${data.user.role}) created successfully!`,
      });

      setInviteResult({
        setupLink: '',
        template: data.user.invitationTemplate || data.invitationTemplate,
      });

      // Reset form
      setFullName('');
      setUsername('');
      setPassword('');
      setMobile('');
      setSelectedProjects([]);
      fetchUsers();
    } catch (err) {
      setFeedback({ type: 'error', message: 'Network error communicating with studio API.' });
    } finally {
      setIsLoading(false);
    }
  };

  const handleCopyInvite = () => {
    if (inviteResult) {
      navigator.clipboard.writeText(inviteResult.template);
      setCopied(true);
      setTimeout(() => setCopied(false), 2500);
    }
  };

  return (
    <div
      className="aum-overlay"
      style={{
        position: 'fixed',
        inset: 0,
        backgroundColor: 'rgba(0, 0, 0, 0.75)',
        backdropFilter: 'blur(4px)',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        zIndex: 1000,
      }}
    >
      <div
        style={{
          width: '100%',
          maxWidth: '850px',
          maxHeight: '90vh',
          backgroundColor: 'var(--bg-secondary)',
          border: '1px solid var(--border-subtle)',
          borderRadius: 'var(--radius-lg)',
          boxShadow: '0 20px 50px rgba(0,0,0,0.5)',
          display: 'flex',
          flexDirection: 'column',
          overflow: 'hidden',
        }}
      >
        {/* Modal Header */}
        <div
          className="aum-header"
          style={{
            borderBottom: '1px solid var(--border-subtle)',
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            gap: '12px',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '10px', minWidth: 0 }}>
            <Users size={20} color="var(--accent-gold)" style={{ flexShrink: 0 }} />
            <h2 style={{ fontSize: '18px', fontWeight: 600, color: 'var(--text-primary)', margin: 0 }}>
              Studio User Onboarding & Multi-Project Assignment
            </h2>
          </div>
          <button
            onClick={onClose}
            style={{
              background: 'none',
              border: 'none',
              color: 'var(--text-muted)',
              cursor: 'pointer',
              padding: '4px',
              flexShrink: 0,
            }}
          >
            <X size={20} />
          </button>
        </div>

        {/* Modal Body */}
        <div className="aum-body" style={{ overflowY: 'auto', flex: 1 }}>
          {feedback && (
            <div
              style={{
                padding: '12px 16px',
                borderRadius: 'var(--radius-md)',
                marginBottom: '20px',
                display: 'flex',
                alignItems: 'center',
                gap: '8px',
                backgroundColor: feedback.type === 'success' ? 'rgba(16, 185, 129, 0.1)' : 'rgba(244, 63, 94, 0.1)',
                color: feedback.type === 'success' ? 'var(--accent-emerald)' : 'var(--accent-rose)',
                fontSize: '13px',
              }}
            >
              {feedback.type === 'success' ? <CheckCircle2 size={16} /> : <AlertCircle size={16} />}
              <span>{feedback.message}</span>
            </div>
          )}

          {/* Invitation Link Box */}
          {inviteResult && (
            <div
              style={{
                padding: '16px',
                backgroundColor: 'var(--bg-tertiary)',
                border: '1px solid var(--accent-gold)',
                borderRadius: 'var(--radius-md)',
                marginBottom: '24px',
              }}
            >
              <div className="aum-invite-header">
                <span style={{ fontSize: '12px', fontWeight: 700, color: 'var(--accent-gold)', textTransform: 'uppercase' }}>
                  Studio Invitation Ready
                </span>
                <button
                  type="button"
                  onClick={handleCopyInvite}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: '6px',
                    padding: '6px 12px',
                    backgroundColor: 'var(--accent-gold)',
                    color: '#0d0f12',
                    border: 'none',
                    borderRadius: 'var(--radius-sm)',
                    fontSize: '12px',
                    fontWeight: 600,
                    cursor: 'pointer',
                  }}
                >
                  {copied ? <Check size={14} /> : <Copy size={14} />}
                  <span>{copied ? 'Copied Invitation!' : 'Copy Invitation Details'}</span>
                </button>
              </div>
              <pre
                className="aum-invite-pre"
                style={{
                  fontSize: '12px',
                  color: 'var(--text-secondary)',
                  backgroundColor: 'var(--bg-surface)',
                  padding: '12px',
                  borderRadius: 'var(--radius-sm)',
                  margin: 0,
                  fontFamily: 'monospace',
                }}
              >
                {inviteResult.template}
              </pre>
            </div>
          )}

          {/* Create User Form */}
          <form onSubmit={handleCreate} style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
            <div className="aum-form-grid">
              <div>
                <label style={{ display: 'block', fontSize: '13px', fontWeight: 500, color: 'var(--text-secondary)', marginBottom: '6px' }}>
                  Full Name <RequiredMark />
                </label>
                <input
                  type="text"
                  placeholder="e.g. Farhaz Patel"
                  value={fullName}
                  maxLength={80}
                  onChange={(e) => setFullName(e.target.value)}
                  style={{
                    width: '100%',
                    padding: '10px 12px',
                    backgroundColor: 'var(--bg-surface)',
                    border: '1px solid var(--border-subtle)',
                    borderRadius: 'var(--radius-sm)',
                    color: 'var(--text-primary)',
                    fontSize: '14px',
                  }}
                />
              </div>

              <div>
                <label style={{ display: 'block', fontSize: '13px', fontWeight: 500, color: 'var(--text-secondary)', marginBottom: '6px' }}>
                  WhatsApp Number <RequiredMark />
                </label>
                <IndianPhoneInput
                  id="aum-whatsapp-number"
                  value={mobile}
                  onChange={setMobile}
                  disabled={isLoading}
                  required
                />
              </div>
            </div>

            <div>
              <label style={{ display: 'block', fontSize: '13px', fontWeight: 500, color: 'var(--text-secondary)', marginBottom: '6px' }}>
                Role <RequiredMark />
              </label>
              <select
                value={role}
                onChange={(e: any) => {
                  const nextRole = e.target.value;
                  setRole(nextRole);
                  if (nextRole !== 'STAFF' && nextRole !== 'CLIENT_LEADER' && !isClientViewerLikeRole(nextRole)) {
                    setSelectedProjects([]);
                  }
                }}
                style={{
                  width: '100%',
                  boxSizing: 'border-box',
                  padding: '10px 12px',
                  backgroundColor: 'var(--bg-surface)',
                  border: '1px solid var(--border-subtle)',
                  borderRadius: 'var(--radius-sm)',
                  color: 'var(--text-primary)',
                  fontSize: '14px',
                }}
              >
                <option value="ADMIN">Admin (Full System Access)</option>
                <option value="STAFF">Staff Architect (All Active Projects by Default)</option>
                <option value="CLIENT_LEADER">Client Leader (Drawings, Chat, Meetings & Approvals)</option>
                <option value="CLIENT_VIEWER">Client Viewer (Read-only Drawing Access)</option>
                <option value="AGENCY">Agency (Read-only Drawing Access)</option>
              </select>
            </div>

            {/* Multi-Project Assignment Section (Staff & Client roles) */}
            {(role === 'STAFF' || role === 'CLIENT_LEADER' || isClientViewerLikeRole(role)) && (
              <div>
                <label style={{ display: 'block', fontSize: '13px', fontWeight: 500, color: 'var(--text-secondary)', marginBottom: '8px' }}>
                  {role === 'STAFF'
                    ? 'Project Assignment (All Projects by default, or select specific projects)'
                    : 'Multi-Project Assignment (Select one or more active studio projects)'}
                </label>
                <div
                  style={{
                    display: 'flex',
                    flexWrap: 'wrap',
                    gap: '8px',
                    padding: '12px',
                    backgroundColor: 'var(--bg-surface)',
                    border: '1px solid var(--border-subtle)',
                    borderRadius: 'var(--radius-md)',
                  }}
                >
                  {role === 'STAFF' && (
                    <button
                      type="button"
                      onClick={() => setSelectedProjects([])}
                      style={{
                        padding: '6px 14px',
                        borderRadius: '20px',
                        border: selectedProjects.length === 0 ? '1px solid var(--accent-gold)' : '1px solid var(--border-subtle)',
                        backgroundColor: selectedProjects.length === 0 ? 'rgba(217, 119, 6, 0.15)' : 'var(--bg-tertiary)',
                        color: selectedProjects.length === 0 ? 'var(--accent-gold)' : 'var(--text-secondary)',
                        fontSize: '12px',
                        fontWeight: 600,
                        cursor: 'pointer',
                        display: 'flex',
                        alignItems: 'center',
                        gap: '6px',
                      }}
                    >
                      <span>{selectedProjects.length === 0 ? '✓' : '○'}</span>
                      <span>All Projects (Default)</span>
                    </button>
                  )}
                  {projects.length === 0 ? (
                    <span style={{ fontSize: '12px', color: 'var(--text-muted)' }}>
                      No active studio projects created yet.
                    </span>
                  ) : (
                    projects.map(p => {
                      const isChecked = selectedProjects.includes(p.id);
                      return (
                        <button
                          key={p.id}
                          type="button"
                          onClick={() => toggleProjectSelection(p.id)}
                          style={{
                            padding: '6px 14px',
                            borderRadius: '20px',
                            border: isChecked ? '1px solid var(--accent-gold)' : '1px solid var(--border-subtle)',
                            backgroundColor: isChecked ? 'rgba(217, 119, 6, 0.15)' : 'var(--bg-tertiary)',
                            color: isChecked ? 'var(--accent-gold)' : 'var(--text-secondary)',
                            fontSize: '12px',
                            fontWeight: 600,
                            cursor: 'pointer',
                            display: 'flex',
                            alignItems: 'center',
                            gap: '6px',
                          }}
                        >
                          <span>{isChecked ? '✓' : '+'}</span>
                          <span>{p.projectCode} — {p.name}</span>
                        </button>
                      );
                    })
                  )}
                </div>
              </div>
            )}

            <div className="aum-form-grid">
              <div>
                <label style={{ display: 'block', fontSize: '13px', fontWeight: 500, color: 'var(--text-secondary)', marginBottom: '6px' }}>
                  Create Username
                </label>
                <input
                  type="text"
                  placeholder="Optional (auto-generated if blank)"
                  value={username}
                  maxLength={40}
                  onChange={(e) => setUsername(sanitizeUsernameInput(e.target.value))}
                  style={{
                    width: '100%',
                    padding: '10px 12px',
                    backgroundColor: 'var(--bg-surface)',
                    border: '1px solid var(--border-subtle)',
                    borderRadius: 'var(--radius-sm)',
                    color: 'var(--text-primary)',
                    fontSize: '14px',
                  }}
                />
              </div>

              <div>
                <label style={{ display: 'block', fontSize: '13px', fontWeight: 500, color: 'var(--text-secondary)', marginBottom: '6px' }}>
                  Create Password
                </label>
                <div style={{ position: 'relative' }}>
                  <input
                    type={showPassword ? 'text' : 'password'}
                    placeholder="Optional (auto-generated if blank)"
                    value={password}
                    maxLength={128}
                    onChange={(e) => setPassword(e.target.value)}
                    style={{
                      width: '100%',
                      padding: '10px 38px 10px 12px',
                      backgroundColor: 'var(--bg-surface)',
                      border: '1px solid var(--border-subtle)',
                      borderRadius: 'var(--radius-sm)',
                      color: 'var(--text-primary)',
                      fontSize: '14px',
                      boxSizing: 'border-box',
                    }}
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((prev) => !prev)}
                    aria-label={showPassword ? 'Hide password' : 'Show password'}
                    style={{
                      position: 'absolute',
                      right: '10px',
                      top: '50%',
                      transform: 'translateY(-50%)',
                      background: 'none',
                      border: 'none',
                      cursor: 'pointer',
                      color: 'var(--text-secondary)',
                      padding: 0,
                      display: 'flex',
                    }}
                  >
                    {showPassword ? <EyeOff size={16} /> : <Eye size={16} />}
                  </button>
                </div>
                <div style={{ fontSize: '11px', color: 'var(--text-muted)', marginTop: '4px' }}>
                  Optional — leave blank to auto-generate. If entered: min 8 characters, no spaces.
                </div>
              </div>
            </div>

            <div style={{ display: 'flex', justifyContent: 'flex-end', marginTop: '8px' }}>
              <button
                type="submit"
                disabled={isLoading}
                className="aum-submit-btn"
                style={{
                  padding: '10px 20px',
                  backgroundColor: 'var(--accent-gold)',
                  color: '#0d0f12',
                  border: 'none',
                  borderRadius: 'var(--radius-sm)',
                  fontSize: '14px',
                  fontWeight: 600,
                  cursor: isLoading ? 'not-allowed' : 'pointer',
                  display: 'flex',
                  alignItems: 'center',
                  gap: '8px',
                }}
              >
                <UserPlus size={16} />
                <span>{isLoading ? 'Creating Account...' : 'Create User & Generate Invitation'}</span>
              </button>
            </div>
          </form>

          {/* Existing Users Table */}
          <div style={{ marginTop: '32px' }}>
            <h3 style={{ fontSize: '15px', fontWeight: 600, color: 'var(--text-primary)', marginBottom: '12px' }}>
              Active Studio Users ({users.length})
            </h3>
            <div className="aum-table-wrap">
              <table style={{ width: '100%', minWidth: '560px', borderCollapse: 'collapse', fontSize: '13px' }}>
                <thead>
                  <tr style={{ borderBottom: '1px solid var(--border-subtle)', textAlign: 'left', color: 'var(--text-muted)' }}>
                    <th style={{ padding: '8px 12px' }}>User</th>
                    <th style={{ padding: '8px 12px' }}>Role</th>
                    <th style={{ padding: '8px 12px' }}>WhatsApp Number</th>
                    <th style={{ padding: '8px 12px' }}>Assigned Projects</th>
                    <th style={{ padding: '8px 12px' }}>Status</th>
                  </tr>
                </thead>
                <tbody>
                  {users.map(u => (
                    <tr key={u.id} style={{ borderBottom: '1px solid var(--border-subtle)' }}>
                      <td style={{ padding: '10px 12px', color: 'var(--text-primary)', fontWeight: 500 }}>
                        <div>{u.fullName}</div>
                        <div style={{ fontSize: '11px', color: 'var(--text-muted)' }}>@{u.username}</div>
                      </td>
                      <td style={{ padding: '10px 12px' }}>
                        <span
                          style={{
                            padding: '3px 8px',
                            borderRadius: '10px',
                            backgroundColor: 'var(--bg-tertiary)',
                            fontSize: '11px',
                            fontWeight: 600,
                            color: u.role === 'ADMIN' ? 'var(--accent-gold)' : u.role === 'STAFF' ? 'var(--accent-emerald)' : 'var(--accent-indigo)',
                          }}
                        >
                          {formatUserRoleLabel(u.role)}
                        </span>
                      </td>
                      <td style={{ padding: '10px 12px', color: 'var(--text-secondary)' }}>{u.mobile}</td>
                      <td style={{ padding: '10px 12px', color: 'var(--text-secondary)' }}>
                        {u.assignedProjects && u.assignedProjects.length > 0
                          ? u.assignedProjects.map(p => p.projectCode).join(', ')
                          : u.role === 'ADMIN' ? 'All Projects' : u.role === 'STAFF' ? 'All Projects (Default)' : 'None'}
                      </td>
                      <td style={{ padding: '10px 12px' }}>
                        <span style={{ color: 'var(--accent-emerald)', fontWeight: 600, fontSize: '11px' }}>
                          ● {u.status}
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
