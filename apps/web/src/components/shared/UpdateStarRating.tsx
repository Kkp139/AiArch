import React, { useEffect, useState } from 'react';
import { Check, MessageSquare, Star, X } from 'lucide-react';

interface UpdateStarRatingProps {
  updateId: string;
  rating?: number | null;
  ratingNote?: string | null;
  canRate?: boolean;
  onRate?: (
    updateId: string,
    rating: number | null,
    ratingNote?: string | null
  ) => Promise<void> | void;
  compact?: boolean;
}

export function UpdateStarRating({
  updateId,
  rating = null,
  ratingNote = null,
  canRate = false,
  onRate,
  compact = false,
}: UpdateStarRatingProps) {
  const [hoverStar, setHoverStar] = useState<number>(0);
  const [busy, setBusy] = useState(false);
  const [editingNote, setEditingNote] = useState(false);
  const [noteDraft, setNoteDraft] = useState(ratingNote || '');

  useEffect(() => {
    setNoteDraft(ratingNote || '');
  }, [ratingNote]);

  const activeStars = hoverStar || rating || 0;

  const handleStarClick = async (star: number) => {
    if (!canRate || !onRate || busy) return;
    setBusy(true);
    try {
      await onRate(updateId, star, ratingNote ?? null);
    } finally {
      setBusy(false);
    }
  };

  const handleClear = async () => {
    if (!canRate || !onRate || busy) return;
    setBusy(true);
    try {
      await onRate(updateId, null, null);
      setEditingNote(false);
      setNoteDraft('');
    } finally {
      setBusy(false);
    }
  };

  const handleSaveNote = async () => {
    if (!canRate || !onRate || busy || !rating) return;
    setBusy(true);
    try {
      await onRate(updateId, rating, noteDraft.trim() || null);
      setEditingNote(false);
    } finally {
      setBusy(false);
    }
  };

  if (!canRate) {
    if (!rating) {
      return compact ? null : (
        <span style={{ fontSize: '11.5px', color: '#9CA3AF', fontStyle: 'italic' }}>
          Not rated yet
        </span>
      );
    }
    return (
      <div style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
        <div style={{ display: 'inline-flex', alignItems: 'center', gap: '3px', flexWrap: 'wrap' }}>
          {[1, 2, 3, 4, 5].map((s) => (
            <Star
              key={s}
              size={compact ? 12 : 14}
              fill={s <= rating ? '#D97706' : 'transparent'}
              color={s <= rating ? '#D97706' : '#D1D5DB'}
            />
          ))}
          <span
            style={{
              marginLeft: '4px',
              fontSize: '11px',
              fontWeight: 700,
              color: '#92400E',
              background: '#FEF3C7',
              padding: '1px 6px',
              borderRadius: '999px',
            }}
          >
            {rating}/5
          </span>
        </div>
        {ratingNote && (
          <div
            style={{
              fontSize: '11px',
              color: '#4A4A4C',
              background: '#F9F4EF',
              padding: '4px 8px',
              borderRadius: '6px',
              display: 'inline-flex',
              alignItems: 'center',
              gap: '4px',
              maxWidth: '280px',
              wordBreak: 'break-word',
            }}
          >
            <MessageSquare size={11} color="#8B5E3C" style={{ flexShrink: 0 }} />
            <span>{ratingNote}</span>
          </div>
        )}
      </div>
    );
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '5px', opacity: busy ? 0.65 : 1 }}>
      <div style={{ display: 'inline-flex', alignItems: 'center', gap: '2px', flexWrap: 'wrap' }}>
        {[1, 2, 3, 4, 5].map((s) => (
          <button
            key={s}
            type="button"
            disabled={busy}
            title={`Rate ${s}/5`}
            onMouseEnter={() => setHoverStar(s)}
            onMouseLeave={() => setHoverStar(0)}
            onClick={() => void handleStarClick(s)}
            style={{
              background: 'none',
              border: 'none',
              padding: '2px',
              cursor: busy ? 'wait' : 'pointer',
              display: 'inline-flex',
              alignItems: 'center',
              lineHeight: 1,
            }}
          >
            <Star
              size={compact ? 14 : 16}
              fill={s <= activeStars ? '#D97706' : 'transparent'}
              color={s <= activeStars ? '#D97706' : '#CBD5E1'}
            />
          </button>
        ))}

        {rating ? (
          <>
            <span
              style={{
                marginLeft: '4px',
                fontSize: '11px',
                fontWeight: 700,
                color: '#92400E',
                background: '#FEF3C7',
                padding: '1px 6px',
                borderRadius: '999px',
              }}
            >
              {rating}/5
            </span>
            <button
              type="button"
              disabled={busy}
              title={ratingNote ? 'Edit feedback note' : 'Add optional note'}
              onClick={() => setEditingNote((v) => !v)}
              style={{
                marginLeft: '4px',
                border: '1px solid #E5E7EB',
                background: '#FFFFFF',
                color: '#4A4A4C',
                borderRadius: '6px',
                padding: '2px 6px',
                fontSize: '10.5px',
                fontWeight: 600,
                cursor: 'pointer',
                display: 'inline-flex',
                alignItems: 'center',
                gap: '3px',
              }}
            >
              <MessageSquare size={10} />
              {ratingNote ? 'Note' : '+ Note'}
            </button>
            <button
              type="button"
              disabled={busy}
              title="Clear rating"
              onClick={() => void handleClear()}
              style={{
                border: 'none',
                background: 'none',
                color: '#9CA3AF',
                padding: '2px',
                cursor: 'pointer',
                display: 'inline-flex',
                alignItems: 'center',
              }}
            >
              <X size={12} />
            </button>
          </>
        ) : (
          <span style={{ marginLeft: '4px', fontSize: '11px', color: '#9CA3AF' }}>
            Optional
          </span>
        )}
      </div>

      {rating && ratingNote && !editingNote && (
        <div
          style={{
            fontSize: '11px',
            color: '#4A4A4C',
            background: '#F9F4EF',
            padding: '4px 8px',
            borderRadius: '6px',
            maxWidth: '280px',
            wordBreak: 'break-word',
          }}
        >
          {ratingNote}
        </div>
      )}

      {editingNote && rating && (
        <div style={{ display: 'flex', gap: '4px', alignItems: 'center', maxWidth: '280px' }}>
          <input
            type="text"
            value={noteDraft}
            onChange={(e) => setNoteDraft(e.target.value)}
            placeholder="Optional feedback note..."
            maxLength={500}
            style={{
              flex: 1,
              minWidth: 0,
              padding: '4px 8px',
              borderRadius: '6px',
              border: '1px solid #D1D5DB',
              fontSize: '11.5px',
              background: '#FFFFFF',
            }}
          />
          <button
            type="button"
            disabled={busy}
            onClick={() => void handleSaveNote()}
            style={{
              border: 'none',
              background: '#352618',
              color: '#FFFFFF',
              borderRadius: '6px',
              padding: '4px 8px',
              fontSize: '11px',
              fontWeight: 700,
              cursor: 'pointer',
              display: 'inline-flex',
              alignItems: 'center',
              gap: '3px',
            }}
          >
            <Check size={11} /> Save
          </button>
        </div>
      )}
    </div>
  );
}
