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

/** The numbers in a stored field, which may hold two ("0812... / 0813..."), normalized. */
export function phoneNumbers(raw: string | null | undefined): string[] {
  return (raw ?? '').split(/[,;/|]/).map(normalizeIdPhone).filter((p) => p !== null);
}

/** Digits for a wa.me link, which only accepts the international form (62…). */
export function waNumber(raw: string | null | undefined): string {
  return phoneNumbers(raw)[0] ?? (raw || '').replace(/\D/g, '');
}

/** Whether the entered number is (one of) the stored one(s), compared in constant time. */
export function phonesMatch(input: unknown, stored: unknown): boolean {
  const a = normalizeIdPhone(input);
  if (!a || typeof stored !== 'string') return false;
  return phoneNumbers(stored).some((b) => a.length === b.length && timingSafeEqual(Buffer.from(a), Buffer.from(b)));
}
