import { timingSafeEqual } from 'crypto';

/**
 * Normalize an Indonesian phone number to canonical international digits
 * (e.g. "0812-3456-7890", "+62 812 3456 7890", "812..." -> "6281234567890").
 * Returns null when the input cannot be a valid Indonesian number.
 */
export function normalizeIdPhone(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  let digits = raw.replace(/\D/g, '');
  if (digits.startsWith('0')) digits = '62' + digits.slice(1);
  else if (digits.startsWith('8')) digits = '62' + digits;
  if (!digits.startsWith('62')) return null;
  if (digits.length < 10 || digits.length > 15) return null;
  return digits;
}

/** Digits for a wa.me link, which only accepts the international form (62…). */
export function waNumber(raw: string | null | undefined): string {
  return normalizeIdPhone(raw) ?? (raw || '').replace(/\D/g, '');
}

/** Constant-time comparison of two normalized phone numbers. */
export function phonesMatch(input: unknown, stored: unknown): boolean {
  const a = normalizeIdPhone(input);
  const b = normalizeIdPhone(stored);
  if (!a || !b || a.length !== b.length) return false;
  return timingSafeEqual(Buffer.from(a), Buffer.from(b));
}
