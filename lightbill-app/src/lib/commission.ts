/**
 * What a partner's referral commission is a percentage of (Tenant.commissionBasis).
 *
 *   bill        the first subscription bill, as far as it was really paid
 *   full_month  the same, but waits for the first bill for a whole month
 *   package     the full package price, also when the first bill is for a few days
 */
import { isExtraBill } from '@/lib/billing';

export const COMMISSION_BASES = ['bill', 'full_month', 'package'] as const;
export type CommissionBasis = (typeof COMMISSION_BASES)[number];

export const commissionBasisOf = (raw: string): CommissionBasis => COMMISSION_BASES.find((b) => b === raw) ?? 'bill';

/** What the partner portal says about it (keys for t()). */
export const COMMISSION_TEXT: Record<CommissionBasis, { card: string; from: string; rule: string }> = {
  bill: {
    card: 'Komisi: {rate}% dari tagihan pertama',
    from: 'Dari tagihan pertama tiap pelanggan baru',
    rule: 'Komisi dihitung dari tagihan pertama yang dilunasi oleh pelanggan, sebanding dengan hari yang ditagih.',
  },
  full_month: {
    card: 'Komisi: {rate}% dari tagihan bulan penuh pertama',
    from: 'Dari tagihan bulan penuh pertama tiap pelanggan baru',
    rule: 'Komisi masuk saat pelanggan melunasi tagihan pertamanya untuk satu bulan penuh.',
  },
  package: {
    card: 'Komisi: {rate}% dari harga paket',
    from: 'Dari harga paket tiap pelanggan baru',
    rule: 'Komisi dihitung dari harga paket penuh dan masuk saat pelanggan melunasi tagihan pertamanya.',
  },
};

interface PaidBill {
  amount: number;
  baseAmount: number | null;
  totalAmount: number | null;
  paidAmount: number | null;
  prorataFactor: number | null;
  prorataNote: string | null;
}

/** The amount a paid bill earns commission on; 0 when it earns none (a later bill may). */
export function commissionableAmount(bill: PaidBill, basis: CommissionBasis): number {
  // Commission is on the subscription, not on an installation or equipment bill.
  if (isExtraBill(bill)) return 0;
  if (basis === 'package') return bill.amount;
  if (basis === 'full_month' && (bill.prorataFactor ?? 1) < 1) return 0;
  // Without tax and fee, and never more than what came in (a discounted bill).
  return Math.min(bill.baseAmount ?? bill.amount, bill.paidAmount ?? bill.totalAmount ?? bill.amount);
}
