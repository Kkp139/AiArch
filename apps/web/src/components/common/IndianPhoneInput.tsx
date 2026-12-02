import React from 'react';
import { extractIndianTenDigits } from '../../utils/phone';

export interface IndianPhoneInputProps {
  id?: string;
  value: string;
  onChange: (tenDigits: string) => void;
  placeholder?: string;
  disabled?: boolean;
  required?: boolean;
  className?: string;
  inputStyle?: React.CSSProperties;
  prefixStyle?: React.CSSProperties;
  'data-testid'?: string;
}

/**
 * Fixed "+91" non-editable prefix + 10-digit numeric-only Indian mobile input.
 */
export const IndianPhoneInput: React.FC<IndianPhoneInputProps> = ({
  id,
  value,
  onChange,
  placeholder = '98XXXXXXXX',
  disabled = false,
  required = false,
  className = '',
  inputStyle,
  prefixStyle,
  'data-testid': testId,
}) => {
  const tenDigits = extractIndianTenDigits(value);

  return (
    <div
      style={{
        display: 'flex',
        alignItems: 'stretch',
        width: '100%',
        border: '1px solid #D1D5DB',
        borderRadius: '10px',
        overflow: 'hidden',
        backgroundColor: disabled ? '#F3F4F6' : '#FFFFFF',
        boxSizing: 'border-box',
      }}
    >
      <span
        aria-hidden="true"
        style={{
          display: 'inline-flex',
          alignItems: 'center',
          justifyContent: 'center',
          padding: '0 12px',
          backgroundColor: '#FAF8F5',
          borderRight: '1px solid #E5DFD5',
          color: '#352618',
          fontSize: '13.5px',
          fontWeight: 700,
          userSelect: 'none',
          flexShrink: 0,
          ...prefixStyle,
        }}
      >
        +91
      </span>
      <input
        id={id}
        type="tel"
        inputMode="numeric"
        autoComplete="tel-national"
        maxLength={10}
        pattern="[6-9][0-9]{9}"
        title="Enter 10-digit Indian mobile number starting with 6, 7, 8, or 9"
        placeholder={placeholder}
        disabled={disabled}
        required={required}
        value={tenDigits}
        data-testid={testId}
        className={className}
        onChange={(e) => {
          const cleaned = e.target.value.replace(/\D/g, '').slice(0, 10);
          onChange(cleaned);
        }}
        style={{
          flex: 1,
          minWidth: 0,
          border: 'none',
          outline: 'none',
          padding: '9px 12px',
          fontSize: '14px',
          backgroundColor: 'transparent',
          color: '#111827',
          ...inputStyle,
        }}
      />
    </div>
  );
};
