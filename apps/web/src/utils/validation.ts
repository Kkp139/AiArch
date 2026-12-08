import React from 'react';

/**
 * Returns today's date in YYYY-MM-DD format using IST (Asia/Kolkata).
 */
export function getTodayIstYmd(): string {
  return new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });
}

/**
 * Prevents typing scientific notation ('e', 'E'), '+', and optionally '-' into number inputs.
 */
export function blockInvalidNumberKeys(
  e: React.KeyboardEvent<HTMLInputElement>,
  allowNegative: boolean = false,
): void {
  const blocked = allowNegative ? ['e', 'E', '+'] : ['e', 'E', '+', '-'];
  if (blocked.includes(e.key)) {
    e.preventDefault();
  }
}

/**
 * Sanitizes username input to lowercase letters, digits, dots, underscores, and hyphens.
 */
export function sanitizeUsernameInput(val: string): string {
  return val.toLowerCase().replace(/[^a-z0-9._-]/g, '').slice(0, 40);
}

/**
 * Sanitizes project code input to uppercase letters, digits, underscores, and hyphens.
 */
export function sanitizeProjectCodeInput(val: string): string {
  return val.toUpperCase().replace(/[^A-Z0-9_-]/g, '').slice(0, 32);
}

export const USERNAME_REGEX = /^[a-z0-9._-]{2,40}$/;
export const PROJECT_CODE_REGEX = /^[A-Z0-9_-]{2,32}$/;
