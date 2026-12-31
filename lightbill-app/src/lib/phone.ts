import { timingSafeEqual } from 'crypto';
import { normalizePhone, phoneNumbers, waNumber } from '@/lib/phone-format';

/** Whether the entered number is (one of) the stored one(s), compared in constant time. */
export function phonesMatch(input: unknown, stored: unknown, country: string): boolean {
  const a = normalizePhone(input, country);
  if (!a || typeof stored !== 'string') return false;
  return phoneNumbers(stored, country).some((b) => a.length === b.length && timingSafeEqual(Buffer.from(a), Buffer.from(b)));
}

/**
 * Who an ISP's alerts go to: its own number and the admin numbers from the
 * settings. The same number written twice ("0812…", "62812…") is listed once.
 */
export function alertPhones(tenant: { phone: string | null; oltAlertAdminPhones: string | null; country: string }): string[] {
  let admins: unknown = [];
  try { admins = JSON.parse(tenant.oltAlertAdminPhones || '[]'); } catch { /* unreadable: the ISP's number only */ }
  return uniquePhones([tenant.phone, ...(Array.isArray(admins) ? admins : [])], tenant.country);
}

export function uniquePhones(phones: unknown[], country: string): string[] {
  const byNumber = new Map<string, string>();
  for (const p of phones) {
    if (typeof p === 'string' && p.trim() && !byNumber.has(waNumber(p, country))) byNumber.set(waNumber(p, country), p);
  }
  return [...byNumber.values()];
}
