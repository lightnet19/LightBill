/** The lines of a bill, as shown to staff and customers, add up to its total. */
import { describe, expect, it } from 'vitest';
import { billLines } from '@/lib/bill-lines';
import { buildInvoiceBreakdown, EXTRA_BILL_NOTE } from '@/lib/billing';

const sum = (lines: { value: number }[]) => lines.reduce((n, l) => n + l.value, 0);

describe('bill lines', () => {
  for (const enableProrata of [false, true]) for (const taxType of ['inclusive', 'exclusive'] as const) for (const enableTax of [false, true]) for (const enableAdminFee of [false, true]) for (const discountAmount of [0, 7000]) {
    it(`add up: prorata=${enableProrata} tax=${enableTax && taxType} fee=${enableAdminFee} discount=${discountAmount}`, () => {
      const b = buildInvoiceBreakdown(150000, new Date('2026-11-12T03:00:00Z'), '2026-11', { timezone: 'Asia/Jakarta', enableProrata, enableTax, taxRate: 11, taxType, enableAdminFee, adminFeeType: 'percent', adminFeeValue: 2 });
      const bill = { ...b, totalAmount: b.totalAmount - discountAmount, discountAmount };
      const lines = billLines(bill, 'IDR');
      expect(sum(lines)).toBe(bill.totalAmount);
      expect(lines.some((l) => l.label === 'Diskon')).toBe(discountAmount > 0);
      if (!enableProrata) expect(lines[0].value).toBe(150000);
    });
  }

  it('names what is charged', () => {
    expect(billLines({ amount: 100000, totalAmount: 50000, prorataFactor: 0.5 }, 'IDR')).toEqual([{ label: 'Harga Paket (prorata 50%)', value: 50000, text: 'Rp 50.000' }]);
    expect(billLines({ amount: 250000, totalAmount: 250000, prorataNote: EXTRA_BILL_NOTE }, 'IDR')[0].label).toBe('Tagihan Tambahan');
    expect(billLines({ amount: 111000, totalAmount: 111000, taxType: 'inclusive', taxRate: 11, taxAmount: 11000 }, 'IDR')[1]).toEqual({ label: 'Termasuk PPN (11%)', value: 0, text: 'Rp 11.000' });
  });

  it('shows a record from before totals were stored as its amount', () => {
    expect(billLines({ amount: 90000, totalAmount: null, taxAmount: null }, 'IDR')).toEqual([{ label: 'Harga Paket', value: 90000, text: 'Rp 90.000' }]);
  });
});
