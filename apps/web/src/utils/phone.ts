/**
 * Extracts up to 10 national digits from an Indian phone string (strips +91 / 91 / 0 prefix and non-digits).
 */
export function extractIndianTenDigits(input: string | null | undefined): string {
  if (!input) return '';
  const digits = input.replace(/\D/g, '');
  if (digits.length === 12 && digits.startsWith('91')) {
    return digits.slice(2);
  }
  if (digits.length === 11 && digits.startsWith('0')) {
    return digits.slice(1);
  }
  return digits.slice(0, 10);
}

/**
 * Validates that the 10-digit input is a valid Indian mobile number starting with 6-9.
 */
export function isValidIndianTenDigits(digits: string): boolean {
  return /^[6-9]\d{9}$/.test(digits.trim());
}

/**
 * Formats 10 digits or raw mobile string into "+91XXXXXXXXXX" for API submission.
 */
export function formatIndianE164(input: string): string {
  const ten = extractIndianTenDigits(input);
  return ten ? `+91${ten}` : '';
}

/**
 * Formats a phone number into "91XXXXXXXXXX" for https://wa.me/ links.
 */
export function formatWhatsAppWaNumber(input: string | null | undefined): string {
  const ten = extractIndianTenDigits(input);
  return isValidIndianTenDigits(ten) ? `91${ten}` : '';
}

export const INDIAN_MOBILE_ERROR =
  'Please enter a valid 10-digit Indian mobile number starting with 6, 7, 8, or 9.';
