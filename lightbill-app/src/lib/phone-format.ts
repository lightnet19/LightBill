/** Phone numbers of any country, usable in the browser too. `country` is where the ISP is ("ID"). */
import { getCountryCallingCode, parsePhoneNumberFromString, type CountryCode } from 'libphonenumber-js';

const parse = (text: string, country: string) => parsePhoneNumberFromString(text, country as CountryCode);

/** "62" for Indonesia. */
export const callingCode = (country: string): string => getCountryCallingCode(country as CountryCode);

/**
 * International digits of a number as people write it: "0812-3456-7890",
 * "+62 812 3456 7890" and "812…" are all 6281234567890 for an ISP in Indonesia.
 * A number from abroad needs its country code. Null if it cannot be a number.
 */
export function normalizePhone(raw: unknown, country: string): string | null {
  if (typeof raw !== 'string') return null;
  const digits = raw.replace(/\D/g, '');
  const international = /^\s*\(?\+/.test(raw) || digits.startsWith('00');
  if (country === 'ID' && !digits.startsWith('00') && (!international || digits.startsWith('62')) && /^(0|8|62)/.test(digits)) {
    const full = digits.startsWith('62') ? digits : `62${digits.replace(/^0/, '')}`;
    return full.length >= 10 && full.length <= 15 ? full : null;
  }
  // Indonesians write the leading 0, so other bare digits are a number from abroad.
  const abroad = parse(`+${digits.replace(/^00/, '')}`, country);
  if (international || country === 'ID') return abroad?.isPossible() ? abroad.number.slice(1) : null;
  const local = parse(digits, country);
  // Without a "+" the country's own numbers come first: a stored "60123456789"
  // is a Malaysian number only where it cannot be a local one.
  const found = local?.isValid() ? local : abroad?.isValid() ? abroad : local?.isPossible() ? local : null;
  return found ? found.number.slice(1) : null;
}

/** The numbers in a stored field, which may hold two ("0812... / 0813..."), normalized. */
export function phoneNumbers(raw: string | null | undefined, country: string): string[] {
  return (raw ?? '').split(/[,;/|]/).map((p) => normalizePhone(p, country)).filter((p) => p !== null);
}

/** Digits for WhatsApp, which only knows the international form (62…). */
export function waNumber(raw: string | null | undefined, country: string): string {
  return phoneNumbers(raw, country)[0] ?? (raw || '').replace(/\D/g, '');
}

/**
 * The number a voucher buyer is stored under. Numbers of other countries keep
 * their "+", or an Italian "39…" could be read as a local one the next time.
 */
export function buyerPhone(digits: string, country: string): string {
  return country === 'ID' ? digits : `+${digits}`;
}
