/**
 * Amounts are whole numbers in the smallest unit of the ISP's currency: 2999 is
 * US$ 29.99, 150000 is Rp 150.000 (nobody uses sen). All arithmetic stays exact;
 * only what people read or type is converted, here.
 */
import { DEFAULT_CURRENCY } from '@/lib/countries';
import type { Language } from '@/lib/i18n';

const formatters = new Map<string, Intl.NumberFormat>();
function formatter(currency: string): Intl.NumberFormat {
  let f = formatters.get(currency);
  // "US$30", but "US$29,99".
  if (!f) formatters.set(currency, (f = new Intl.NumberFormat('id-ID', { style: 'currency', currency, trailingZeroDisplay: 'stripIfInteger' } as Intl.NumberFormatOptions)));
  return f;
}

export function isCurrency(code: unknown): code is string {
  return typeof code === 'string' && Intl.supportedValuesOf('currency').includes(code);
}

/** Digits behind the comma: 0 for Rp and yen, 2 for most, 3 for some dinars. */
export function currencyDigits(currency: string): number {
  return currency === DEFAULT_CURRENCY ? 0 : formatter(currency).resolvedOptions().maximumFractionDigits ?? 2;
}

/** An amount as a plain number of whole units, for spreadsheets and input fields: 2999 -> 29.99. */
export const toUnits = (amount: number, currency: string): number => amount / 10 ** currencyDigits(currency);

/** What was typed, in whole units, as an amount: 29.99 -> 2999. */
export const fromUnits = (units: number, currency: string): number => Math.round(units * 10 ** currencyDigits(currency));

/** "Rp 150.000", "US$29,99", "-Rp 5.000"; in English "Rp 150,000", "US$29.99". */
export function formatMoney(amount: number, currency: string, lang: Language = 'id'): string {
  const text = currency === DEFAULT_CURRENCY
    ? `${amount < 0 ? '-' : ''}Rp ${Math.abs(amount).toLocaleString('id-ID')}`
    : formatter(currency).format(toUnits(amount, currency)).replace(/\u00a0/g, ' ');
  // Same symbols in both languages; only the separators trade places.
  return lang === 'en' ? text.replace(/(?<=\d)[.,](?=\d)/g, (c) => (c === '.' ? ',' : '.')) : text;
}

/** "Rp", "US$", "RM". */
export function currencySymbol(currency: string): string {
  if (currency === DEFAULT_CURRENCY) return 'Rp';
  return formatter(currency).formatToParts(0).find((p) => p.type === 'currency')?.value ?? currency;
}

/** The amount in a text written by formatMoney; null if there is none. */
export function parseMoney(text: string, currency: string): number | null {
  const m = /\d[\d.]*(?:,\d+)?/.exec(text);
  if (!m) return null;
  return fromUnits(Number(m[0].replaceAll('.', '').replace(',', '.')), currency);
}
