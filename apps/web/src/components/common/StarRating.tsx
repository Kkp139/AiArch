import React from 'react';
import { Star } from 'lucide-react';

export interface StarRatingProps {
  value: number | null | undefined;
  onChange?: (next: number | null) => void;
  readOnly?: boolean;
  size?: number;
  label?: string;
}

/**
 * Reusable 1-5 Star Rating component.
 * In interactive mode, clicking an already-selected star clears the rating back to null.
 */
export const StarRating: React.FC<StarRatingProps> = ({
  value,
  onChange,
  readOnly = false,
  size = 18,
  label,
}) => {
  const current = value ?? 0;

  return (
    <div style={{ display: 'inline-flex', alignItems: 'center', gap: '4px' }} data-testid="star-rating">
      {label && (
        <span style={{ fontSize: '12px', color: '#686869', marginRight: '4px', fontWeight: 500 }}>
          {label}
        </span>
      )}
      {[1, 2, 3, 4, 5].map((star) => {
        const filled = star <= current;
        if (readOnly) {
          return (
            <Star
              key={star}
              size={size}
              fill={filled ? '#D99B26' : 'none'}
              color={filled ? '#D99B26' : '#D1D5DB'}
              data-testid={`star-display-${star}`}
            />
          );
        }
        return (
          <button
            key={star}
            type="button"
            onClick={() => onChange?.(current === star ? null : star)}
            aria-label={`Rate ${star} star${star === 1 ? '' : 's'}`}
            data-testid={`star-btn-${star}`}
            style={{
              background: 'none',
              border: 'none',
              padding: '2px',
              cursor: 'pointer',
              display: 'inline-flex',
              alignItems: 'center',
              justifyContent: 'center',
              transition: 'transform 0.1s ease',
            }}
          >
            <Star
              size={size}
              fill={filled ? '#D99B26' : 'none'}
              color={filled ? '#D99B26' : '#C4C4C6'}
            />
          </button>
        );
      })}
      {current > 0 && (
        <span
          style={{ fontSize: '12px', fontWeight: 600, color: '#916325', marginLeft: '4px' }}
          data-testid="star-rating-value"
        >
          {current}/5
        </span>
      )}
    </div>
  );
};
