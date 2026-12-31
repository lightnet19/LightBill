/** Money and phone numbers on a page follow the ISP, as its dates do (lib/isp-zone.ts). */
import { DEFAULT_COUNTRY, DEFAULT_CURRENCY } from '@/lib/countries';
import { currencySymbol, formatMoney, fromUnits, toUnits } from '@/lib/money';
import { setIspZone } from '@/lib/isp-zone';

const read = (key: 'currency' | 'country') => (typeof document === 'undefined' ? undefined : document.documentElement.dataset[key]);

/** Set by the root layout for staff, and by setIspLocale on pages that learn the ISP from their data. */
export const ispCurrency = (): string => read('currency') || DEFAULT_CURRENCY;
export const ispCountry = (): string => read('country') || DEFAULT_COUNTRY;

export const money = (amount: number): string => formatMoney(amount, ispCurrency());
export const moneySymbol = (): string => currencySymbol(ispCurrency());

export interface IspLocale { timezone?: string; country?: string; currency?: string; language?: string }

/** Call before showing anything of an ISP. */
export function setIspLocale(isp: IspLocale | null | undefined): void {
  setIspZone(isp?.timezone);
  if (typeof document === 'undefined') return;
  if (isp?.country) document.documentElement.dataset.country = isp.country;
  if (isp?.currency) document.documentElement.dataset.currency = isp.currency;
}

/** Short form for chart axes: "Rp 1,5 jt". */
export function compactMoney(amount: number): string {
  const n = new Intl.NumberFormat('id-ID', { notation: 'compact', maximumFractionDigits: 1 });
  return `${moneySymbol()} ${n.format(toUnits(amount, ispCurrency()))}`;
}

/** A suggested price in Rupiah says nothing in another currency: start at 0 there. */
export const rupiahDefault = (amount: number): number => (ispCurrency() === DEFAULT_CURRENCY ? amount : 0);

/** An example for phone fields. */
export const phoneExample = (): string => (ispCountry() === DEFAULT_COUNTRY ? '081234567890' : 'nomor lokal atau +kode negara');

/** An everyday bill, for previews of message templates. */
export const sampleBill = (): string => money(ispCurrency() === DEFAULT_CURRENCY ? 150000 : fromUnits(25, ispCurrency()));
