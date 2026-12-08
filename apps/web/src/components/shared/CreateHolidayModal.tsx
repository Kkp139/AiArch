import React, { useState, useEffect, useCallback, useMemo } from 'react';
import { CalendarOff, Trash2, X, AlertTriangle, CheckCircle2 } from 'lucide-react';

export interface HolidayItem {
  id: string;
  title: string;
  startDate: string;
  endDate: string;
  reason?: string | null;
  createdByName?: string;
}

export interface CreateHolidayModalProps {
  isOpen: boolean;
  onClose: () => void;
  authHeaders: Record<string, string>;
  onHolidayChanged?: () => void;
}

function getTodayYmd(): string {
  return new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });
}

function formatShortYmd(ymd: string): string {
  const d = new Date(`${ymd}T00:00:00`);
  if (Number.isNaN(d.getTime())) return ymd;
  return d.toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' });
}

export const CreateHolidayModal: React.FC<CreateHolidayModalProps> = ({
  isOpen,
  onClose,
  authHeaders,
  onHolidayChanged,
}) => {
  const today = useMemo(() => getTodayYmd(), []);
  const [holidays, setHolidays] = useState<HolidayItem[]>([]);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  const [title, setTitle] = useState('');
  const [startDate, setStartDate] = useState(today);
  const [endDate, setEndDate] = useState(today);
  const [reason, setReason] = useState('');
  const [feedback, setFeedback] = useState<{ type: 'success' | 'warning' | 'error'; text: string } | null>(null);

  const fetchHolidays = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch('/api/attendance/holidays', { headers: authHeaders });
      if (res.ok) {
        const data = await res.json();
        if (Array.isArray(data)) setHolidays(data);
      }
    } catch {
      // ignore network error
    } finally {
      setLoading(false);
    }
  }, [authHeaders]);

  useEffect(() => {
    if (isOpen) {
      setFeedback(null);
      setConfirmDeleteId(null);
      void fetchHolidays();
    } else {
      setTitle('');
      setReason('');
      setStartDate(today);
      setEndDate(today);
      setConfirmDeleteId(null);
      setFeedback(null);
    }
  }, [isOpen, fetchHolidays, today]);

  const sortedHolidays = useMemo(() => {
    const upcoming = holidays.filter((h) => h.endDate >= today).sort((a, b) => a.startDate.localeCompare(b.startDate));
    const past = holidays.filter((h) => h.endDate < today).sort((a, b) => b.startDate.localeCompare(a.startDate));
    return [...upcoming, ...past];
  }, [holidays, today]);

  if (!isOpen) return null;

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim() || title.trim().length < 2) {
      setFeedback({ type: 'error', text: 'Please enter a holiday title (at least 2 characters).' });
      return;
    }
    if (startDate < today) {
      setFeedback({ type: 'error', text: 'Cannot create a holiday for a past date.' });
      return;
    }
    if (endDate < startDate) {
      setFeedback({ type: 'error', text: 'End date cannot be earlier than start date.' });
      return;
    }
    const overlapping = holidays.find((h) => h.startDate <= endDate && h.endDate >= startDate);
    if (overlapping) {
      const range =
        overlapping.startDate === overlapping.endDate
          ? formatShortYmd(overlapping.startDate)
          : `${formatShortYmd(overlapping.startDate)} – ${formatShortYmd(overlapping.endDate)}`;
      setFeedback({
        type: 'error',
        text: `Holiday dates overlap with existing holiday "${overlapping.title}" (${range}).`,
      });
      return;
    }

    setSaving(true);
    setFeedback(null);
    try {
      const res = await fetch('/api/attendance/holidays', {
        method: 'POST',
        headers: { ...authHeaders, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          title: title.trim(),
          startDate,
          endDate,
          reason: reason.trim() || undefined,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setFeedback({ type: 'error', text: data.error || 'Failed to create holiday.' });
        return;
      }

      setTitle('');
      setReason('');
      setStartDate(today);
      setEndDate(today);
      if (data.warning) {
        setFeedback({ type: 'warning', text: `Holiday created and all users notified. ${data.warning}` });
      } else {
        setFeedback({ type: 'success', text: 'Holiday created and all users have been notified.' });
      }
      await fetchHolidays();
      onHolidayChanged?.();
    } catch {
      setFeedback({ type: 'error', text: 'Network error while creating holiday.' });
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (id: string) => {
    setDeletingId(id);
    setFeedback(null);
    try {
      const res = await fetch(`/api/attendance/holidays/${encodeURIComponent(id)}`, {
        method: 'DELETE',
        headers: authHeaders,
      });
      const data = await res.json();
      if (!res.ok) {
        setFeedback({ type: 'error', text: data.error || 'Failed to delete holiday.' });
        return;
      }
      setConfirmDeleteId(null);
      setFeedback({ type: 'success', text: 'Holiday removed.' });
      await fetchHolidays();
      onHolidayChanged?.();
    } catch {
      setFeedback({ type: 'error', text: 'Network error while deleting holiday.' });
    } finally {
      setDeletingId(null);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      data-testid="create-holiday-modal"
      style={{
        position: 'fixed',
        inset: 0,
        zIndex: 1300,
        backgroundColor: 'rgba(12, 12, 13, 0.55)',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        padding: '16px',
      }}
      onClick={onClose}
    >
      <div
        style={{
          width: '100%',
          maxWidth: '520px',
          maxHeight: '90vh',
          overflowY: 'auto',
          backgroundColor: '#FFFFFF',
          borderRadius: '18px',
          padding: '22px',
          boxShadow: '0 24px 60px rgba(0, 0, 0, 0.25)',
          border: '1px solid #EAE6E1',
          boxSizing: 'border-box',
        }}
        onClick={(e) => e.stopPropagation()}
      >
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '14px' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
            <div
              style={{
                width: '36px',
                height: '36px',
                borderRadius: '10px',
                background: '#FEF3C7',
                color: '#B45309',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
              }}
            >
              <CalendarOff size={18} />
            </div>
            <div>
              <h3 style={{ margin: 0, fontSize: '17px', fontWeight: 800, color: '#1D1D1F' }}>
                Studio Holidays
              </h3>
              <p style={{ margin: 0, fontSize: '12px', color: '#686869' }}>
                Blocks Clock-In/Out &amp; Meetings and notifies all users
              </p>
            </div>
          </div>
          <button
            type="button"
            aria-label="Close holiday modal"
            onClick={onClose}
            style={{
              background: '#F5F5F7',
              border: 'none',
              borderRadius: '10px',
              width: '32px',
              height: '32px',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              cursor: 'pointer',
              color: '#4A4A4C',
            }}
          >
            <X size={16} />
          </button>
        </div>

        {feedback && (
          <div
            style={{
              display: 'flex',
              alignItems: 'flex-start',
              gap: '8px',
              padding: '10px 12px',
              borderRadius: '10px',
              marginBottom: '14px',
              fontSize: '12.5px',
              fontWeight: 600,
              backgroundColor:
                feedback.type === 'error'
                  ? '#FEF2F2'
                  : feedback.type === 'warning'
                    ? '#FFFBEB'
                    : '#ECFDF3',
              color:
                feedback.type === 'error'
                  ? '#B91C1C'
                  : feedback.type === 'warning'
                    ? '#B45309'
                    : '#027A48',
              border: `1px solid ${
                feedback.type === 'error'
                  ? '#FECACA'
                  : feedback.type === 'warning'
                    ? '#FDE68A'
                    : '#A7F3D0'
              }`,
            }}
          >
            {feedback.type === 'success' ? (
              <CheckCircle2 size={16} style={{ flexShrink: 0, marginTop: '1px' }} />
            ) : (
              <AlertTriangle size={16} style={{ flexShrink: 0, marginTop: '1px' }} />
            )}
            <span>{feedback.text}</span>
          </div>
        )}

        <form onSubmit={handleCreate} style={{ display: 'flex', flexDirection: 'column', gap: '12px', marginBottom: '20px' }}>
          <div>
            <label style={{ display: 'block', fontSize: '12.5px', fontWeight: 700, color: '#352618', marginBottom: '5px' }}>
              Holiday Title *
            </label>
            <input
              type="text"
              placeholder="e.g. Diwali Break, Republic Day"
              maxLength={120}
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              required
              style={{
                width: '100%',
                padding: '9px 12px',
                borderRadius: '10px',
                border: '1.5px solid #D5CEC4',
                fontSize: '13.5px',
                boxSizing: 'border-box',
              }}
            />
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '10px' }}>
            <div>
              <label style={{ display: 'block', fontSize: '12.5px', fontWeight: 700, color: '#352618', marginBottom: '5px' }}>
                Start Date *
              </label>
              <input
                type="date"
                value={startDate}
                min={today}
                onChange={(e) => {
                  const val = e.target.value;
                  setStartDate(val);
                  if (endDate < val) setEndDate(val);
                }}
                required
                style={{
                  width: '100%',
                  padding: '8px 10px',
                  borderRadius: '10px',
                  border: '1.5px solid #D5CEC4',
                  fontSize: '13px',
                  boxSizing: 'border-box',
                }}
              />
            </div>
            <div>
              <label style={{ display: 'block', fontSize: '12.5px', fontWeight: 700, color: '#352618', marginBottom: '5px' }}>
                End Date *
              </label>
              <input
                type="date"
                value={endDate}
                min={startDate >= today ? startDate : today}
                onChange={(e) => setEndDate(e.target.value)}
                required
                style={{
                  width: '100%',
                  padding: '8px 10px',
                  borderRadius: '10px',
                  border: '1.5px solid #D5CEC4',
                  fontSize: '13px',
                  boxSizing: 'border-box',
                }}
              />
            </div>
          </div>

          <div>
            <label style={{ display: 'block', fontSize: '12.5px', fontWeight: 700, color: '#352618', marginBottom: '5px' }}>
              Note / Reason (Optional)
            </label>
            <input
              type="text"
              placeholder="e.g. Studio closed for festival"
              maxLength={300}
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              style={{
                width: '100%',
                padding: '9px 12px',
                borderRadius: '10px',
                border: '1.5px solid #D5CEC4',
                fontSize: '13.5px',
                boxSizing: 'border-box',
              }}
            />
          </div>

          <button
            type="submit"
            disabled={saving}
            style={{
              backgroundColor: '#352618',
              color: '#FFFFFF',
              border: 'none',
              borderRadius: '10px',
              padding: '10px 16px',
              fontSize: '13.5px',
              fontWeight: 700,
              cursor: saving ? 'not-allowed' : 'pointer',
              opacity: saving ? 0.7 : 1,
            }}
          >
            {saving ? 'Creating Holiday...' : 'Create Holiday & Notify All'}
          </button>
        </form>

        <div style={{ borderTop: '1px solid #EAE6E1', paddingTop: '14px' }}>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '10px' }}>
            <h4 style={{ margin: 0, fontSize: '13.5px', fontWeight: 700, color: '#1D1D1F' }}>
              Scheduled Holidays ({sortedHolidays.length})
            </h4>
          </div>

          {loading ? (
            <div style={{ fontSize: '12.5px', color: '#686869', padding: '12px 0' }}>Loading holidays...</div>
          ) : sortedHolidays.length === 0 ? (
            <div
              style={{
                fontSize: '12.5px',
                color: '#686869',
                background: '#FAF8F5',
                border: '1px dashed #D5CEC4',
                borderRadius: '10px',
                padding: '14px',
                textAlign: 'center',
              }}
            >
              No holidays scheduled yet.
            </div>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '8px', maxHeight: '240px', overflowY: 'auto' }}>
              {sortedHolidays.map((h) => {
                const isPast = h.endDate < today;
                const dateLabel =
                  h.startDate === h.endDate
                    ? formatShortYmd(h.startDate)
                    : `${formatShortYmd(h.startDate)} – ${formatShortYmd(h.endDate)}`;
                return (
                  <div
                    key={h.id}
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      gap: '10px',
                      padding: '10px 12px',
                      borderRadius: '10px',
                      border: '1px solid #EAE6E1',
                      backgroundColor: isPast ? '#FAFAFB' : '#FFFFFF',
                      opacity: isPast ? 0.72 : 1,
                    }}
                  >
                    <div style={{ minWidth: 0, flex: 1 }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                        <span style={{ fontSize: '13.5px', fontWeight: 700, color: '#1D1D1F' }}>{h.title}</span>
                        <span
                          style={{
                            fontSize: '11px',
                            fontWeight: 700,
                            padding: '2px 8px',
                            borderRadius: '999px',
                            backgroundColor: isPast ? '#F3F4F6' : '#FEF3C7',
                            color: isPast ? '#6B7280' : '#B45309',
                          }}
                        >
                          {dateLabel}
                        </span>
                      </div>
                      {h.reason && (
                        <div style={{ fontSize: '11.5px', color: '#686869', marginTop: '2px' }}>{h.reason}</div>
                      )}
                    </div>

                    {confirmDeleteId === h.id ? (
                      <div style={{ display: 'flex', alignItems: 'center', gap: '6px', flexShrink: 0 }}>
                        <button
                          type="button"
                          disabled={deletingId === h.id}
                          onClick={() => handleDelete(h.id)}
                          style={{
                            background: '#DC2626',
                            color: '#FFFFFF',
                            border: 'none',
                            borderRadius: '7px',
                            padding: '5px 9px',
                            fontSize: '11.5px',
                            fontWeight: 700,
                            cursor: 'pointer',
                          }}
                        >
                          {deletingId === h.id ? '...' : 'Confirm'}
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteId(null)}
                          style={{
                            background: '#F3F4F6',
                            color: '#4B5563',
                            border: 'none',
                            borderRadius: '7px',
                            padding: '5px 8px',
                            fontSize: '11.5px',
                            fontWeight: 600,
                            cursor: 'pointer',
                          }}
                        >
                          Cancel
                        </button>
                      </div>
                    ) : (
                      <button
                        type="button"
                        aria-label={`Delete ${h.title}`}
                        onClick={() => setConfirmDeleteId(h.id)}
                        style={{
                          background: '#FEF2F2',
                          color: '#DC2626',
                          border: 'none',
                          borderRadius: '8px',
                          width: '30px',
                          height: '30px',
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'center',
                          cursor: 'pointer',
                          flexShrink: 0,
                        }}
                      >
                        <Trash2 size={14} />
                      </button>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
