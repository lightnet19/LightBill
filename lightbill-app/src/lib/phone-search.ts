/**
 * The same number is written "0812…", "62812…" and "+62 812-…". WhatsApp shows
 * the last form, customers are mostly stored as the first.
 */
import { callingCode } from '@/lib/phone-format';

/** The part of a typed phone number that every way of writing it shares; null if it is not one. */
export function phoneCore(text: string, country: string): string | null {
  if (!/^[\d\s+().-]+$/.test(text)) return null;
  const core = text.replace(/\D/g, '').replace(new RegExp(`^(00)?${callingCode(country)}|^0`), '');
  return core.length >= 4 ? core : null;
}

export function phoneIncludes(stored: string | null | undefined, text: string, country: string): boolean {
  if (!stored) return false;
  const core = phoneCore(text, country);
  return stored.includes(text) || (core !== null && stored.replace(/\D/g, '').includes(core));
}
