/**
 * Loket Kasir: payments taken face to face. One visit pays one customer's
 * bills in one go, is answered with a receipt, and is counted in the cashier's
 * takings of the day.
 */
import prisma from '@/lib/prisma';
import { billLines } from '@/lib/bill-lines';
import { invoiceCode } from '@/lib/codes';
import { formatMoney } from '@/lib/money';
import { formatPeriod, say, type Language } from '@/lib/i18n';
import { formatLongDate, startOfZonedDay, zonedParts } from '@/lib/time';
import { invoiceTotal } from '@/lib/payment/settle-invoice';

export const COUNTER_METHODS = ['tunai', 'transfer', 'qris'] as const;
export type CounterMethod = (typeof COUNTER_METHODS)[number];

export interface CounterBill { id: string; code: string; period: string; total: number; dueDate: string; overdue: boolean }
export interface CounterCustomer {
  id: string; name: string; phone: string | null; pppoeUser: string | null; status: string;
  bills: CounterBill[]; total: number;
}

export interface ReceiptBill { id: string; code: string; period: string; total: number; lines: { label: string; text: string }[] }
export interface Receipt {
  customer: string;
  bills: ReceiptBill[];
  total: number;
  method: string;
  paidAt: string;
  cashier: string;
}

type InvoiceRow = Parameters<typeof billLines>[0] & { id: string; period: string };

export function receiptBill(inv: InvoiceRow, currency: string, lang: Language): ReceiptBill {
  return {
    id: inv.id,
    code: invoiceCode(inv.id),
    period: inv.period,
    total: invoiceTotal({ amount: inv.amount, totalAmount: inv.totalAmount ?? null }),
    lines: billLines(inv, currency, lang).map(({ label, text }) => ({ label, text })),
  };
}

/** What this staff member recorded as paid today (the ISP's calendar day), one receipt per visit. */
export async function takingsToday(user: { tenantId: string; id: string; name: string; timezone: string; currency: string }, lang: Language) {
  const since = startOfZonedDay(zonedParts(new Date(), user.timezone), user.timezone);
  const rows = await prisma.invoice.findMany({
    where: { tenantId: user.tenantId, paidById: user.id, status: 'lunas', paidDate: { gte: since } },
    include: { customer: { select: { name: true } } },
    orderBy: [{ paidDate: 'desc' }, { period: 'asc' }],
  });

  const totals: Record<string, number> = {};
  const visits = new Map<string, Receipt>();
  for (const inv of rows) {
    const method = inv.method || 'tunai';
    const amount = inv.paidAmount ?? invoiceTotal(inv);
    totals[method] = (totals[method] ?? 0) + amount;
    // Bills settled together carry the same moment.
    const paidAt = inv.paidDate!.toISOString();
    const key = `${inv.customerId} ${paidAt} ${method}`;
    const visit = visits.get(key) ?? { customer: inv.customer.name, bills: [], total: 0, method, paidAt, cashier: user.name };
    visit.bills.push(receiptBill(inv, user.currency, lang));
    visit.total += amount;
    visits.set(key, visit);
  }
  return { totals, receipts: [...visits.values()] };
}

/** The receipt as a message, in the ISP's language. */
export function receiptMessage(isp: { name: string; currency: string; timezone: string; language: Language }, receipt: Receipt, note: string): { subject: string; text: string } {
  const lang = isp.language;
  const money = (n: number) => formatMoney(n, isp.currency, lang);
  const periods = receipt.bills.map((b) => formatPeriod(b.period, lang)).join(', ');
  const codes = receipt.bills.map((b) => b.code).join(', ');
  const method = receipt.method === 'tunai' ? say(lang, 'Tunai', 'Cash') : receipt.method === 'qris' ? 'QRIS' : say(lang, 'Transfer', 'Bank transfer');
  const date = formatLongDate(new Date(receipt.paidAt), isp.timezone, lang);
  const text = say(lang,
    `📢 *TANDA TERIMA PEMBAYARAN ${isp.name.toUpperCase()}*\n\nHalo Kak *${receipt.customer}*,\n\nTerima kasih, pembayaran Anda di loket sudah kami terima.\n\n• *No:* ${codes}\n• *Periode:* ${periods}\n• *Jumlah Bayar:* ${money(receipt.total)}\n• *Metode:* ${method}\n• *Tanggal:* ${date}\n• *Status:* *LUNAS*\n\n${note}\n\n*${isp.name}*`,
    `📢 *PAYMENT RECEIPT FROM ${isp.name.toUpperCase()}*\n\nHello *${receipt.customer}*,\n\nThank you, we have received your payment at our counter.\n\n• *No:* ${codes}\n• *Period:* ${periods}\n• *Amount paid:* ${money(receipt.total)}\n• *Method:* ${method}\n• *Date:* ${date}\n• *Status:* *PAID*\n\n${note}\n\n*${isp.name}*`);
  return { subject: say(lang, `Tanda terima pembayaran ${isp.name}`, `Payment receipt from ${isp.name}`), text };
}
