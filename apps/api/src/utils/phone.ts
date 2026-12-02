/**
 * Normalizes and validates an Indian 10-digit mobile number.
 * Accepts "9876543210", "+919876543210", "+91 98765 43210", "919876543210", or "09876543210".
 * Returns "+91XXXXXXXXXX" if valid (10 digits starting with 6-9), otherwise null.
 */
export function normalizeIndianMobile(input: string | null | undefined): string | null {
  if (!input) return null;
  const digits = input.replace(/\D/g, '');

  let tenDigits = digits;
  if (digits.length === 12 && digits.startsWith('91')) {
    tenDigits = digits.slice(2);
  } else if (digits.length === 11 && digits.startsWith('0')) {
    tenDigits = digits.slice(1);
  }

  if (!/^[6-9]\d{9}$/.test(tenDigits)) {
    return null;
  }

  return `+91${tenDigits}`;
}

export const INDIAN_MOBILE_ERROR =
  'Please enter a valid 10-digit Indian mobile number starting with 6, 7, 8, or 9.';
