import { formatMoney } from '@/lib/money';
import { isExtraBill } from '@/lib/billing';
import { translate, type Language } from '@/lib/i18n';

export interface BillFigures {
  amount: number;
  totalAmount?: number | null;
  taxRate?: number | null;
  taxAmount?: number | null;
  taxType?: string | null;
  adminFee?: number | null;
  discountAmount?: number | null;
  prorataFactor?: number | null;
  prorataNote?: string | null;
}

export interface BillLine {
  label: string;
  /** What this line adds to the total; 0 for information only. */
  value: number;
  /** The figure as shown, with its sign. */
  text: string;
}

export const isProrated = (inv: BillFigures) => !!inv.prorataFactor && inv.prorataFactor < 1;

/**
 * The lines of a bill as shown to people. They always add up to its total:
 * the price is what remains after tax, fee and discount, so a month billed for
 * some days shows the price of those days, not of the whole month.
 */
export function billLines(inv: BillFigures, currency: string, lang: Language = 'id'): BillLine[] {
  const shown = (n: number) => formatMoney(n, currency, lang);
  const total = inv.totalAmount ?? inv.amount;
  const itemized = inv.totalAmount != null;
  const tax = itemized ? inv.taxAmount ?? 0 : 0;
  const fee = itemized ? inv.adminFee ?? 0 : 0;
  const discount = itemized ? inv.discountAmount ?? 0 : 0;
  const included = inv.taxType === 'inclusive';
  const price = total + discount - fee - (included ? 0 : tax);

  const name = isExtraBill({ prorataNote: inv.prorataNote ?? null }) ? 'Tagihan Tambahan' : 'Harga Paket';
  const lines: BillLine[] = [{
    label: isProrated(inv) ? `${name} (prorata ${Math.round(inv.prorataFactor! * 100)}%)` : name,
    value: price,
    text: shown(price),
  }];
  if (tax) {
    lines.push(included
      ? { label: `Termasuk PPN (${inv.taxRate}%)`, value: 0, text: shown(tax) }
      : { label: `PPN (${inv.taxRate}%)`, value: tax, text: `+${shown(tax)}` });
  }
  if (fee) lines.push({ label: 'Biaya Admin', value: fee, text: `+${shown(fee)}` });
  if (discount) lines.push({ label: 'Diskon', value: -discount, text: `-${shown(discount)}` });
  return lines.map((line) => ({ ...line, label: translate(line.label, lang) }));
}
