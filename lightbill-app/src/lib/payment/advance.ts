/**
 * Paying months in advance: the bill being paid plus the following months,
 * created now if they do not exist yet. Shared by online checkout and
 * transfer-receipt upload.
 *
 * A new month costs the full current package price with the ISP's tax and fee.
 * It is never copied from the bill being paid, which may be prorated or
 * discounted. Days of a temporary stop are not charged: someone who returns and
 * pays an old bill "plus the next months" was away for some of those.
 */
import { zoneOf } from '@/lib/tenant-zone';
import type { Invoice } from '@prisma/client';
import prisma from '@/lib/prisma';
import { notExtraBill } from '@/lib/billing';
import { monthBreakdown, type BillingSettings } from '@/lib/monthly-invoice';
import { isUniqueViolation } from '@/lib/prisma-errors';
import { invoiceTotal, PAYABLE_STATUSES } from '@/lib/payment/settle-invoice';
import { addMonths, daysInMonth, endOfZonedDay, periodOf, zonedParts } from '@/lib/time';

export const parseAdvanceMonths = (raw: unknown) => Math.min(Math.max(Math.floor(Number(raw) || 0), 0), 12);

export async function invoicesWithAdvance(invoice: Invoice, months: number, price: number, tenant: BillingSettings) {
  const invoices: Invoice[] = [invoice];
  const [year, month] = invoice.period.split('-').map(Number);
  const due = zonedParts(new Date(invoice.dueDate), zoneOf(tenant));
  const customer = await prisma.customer.findUniqueOrThrow({ where: { id: invoice.customerId } });

  for (let i = 1; i <= months; i++) {
    const period = periodOf(addMonths({ year, month }, i));
    const where = { tenantId: invoice.tenantId, customerId: invoice.customerId, period };
    let next = await prisma.invoice.findFirst({ where: { ...where, ...notExtraBill } });
    if (!next) {
      const dueMonth = addMonths(due, i);
      const day = Math.min(due.day, daysInMonth(dueMonth.year, dueMonth.month)); // 31 Jan -> 28 Feb
      const b = await monthBreakdown(customer, price, period, tenant);
      if (!b) continue;
      try {
        next = await prisma.invoice.create({
          data: {
            ...where,
            periodKey: period,
            amount: b.amount,
            baseAmount: b.baseAmount,
            taxRate: b.taxRate,
            taxAmount: b.taxAmount,
            taxType: b.taxType,
            adminFee: b.adminFee,
            totalAmount: b.totalAmount,
            prorataFactor: b.prorataFactor,
            prorataNote: b.prorataNote,
            status: 'terbit',
            dueDate: endOfZonedDay({ ...dueMonth, day }, zoneOf(tenant)),
          },
        });
      } catch (err) {
        // Created concurrently by another request: use that invoice.
        if (!isUniqueViolation(err)) throw err;
        next = await prisma.invoice.findFirst({ where: { ...where, ...notExtraBill } });
      }
    }
    // Months already paid, cancelled or still in draft are not charged.
    if (next && PAYABLE_STATUSES.includes(next.status)) invoices.push(next);
  }
  return { invoices, total: invoices.reduce((sum, inv) => sum + invoiceTotal(inv), 0) };
}

/** What `invoicesWithAdvance` would charge, without creating any invoice. */
export async function quoteAdvance(invoice: Invoice, months: number, price: number, tenant: BillingSettings) {
  const [year, month] = invoice.period.split('-').map(Number);
  const periods = Array.from({ length: months }, (_, i) => periodOf(addMonths({ year, month }, i + 1)));
  const existing = await prisma.invoice.findMany({
    where: { tenantId: invoice.tenantId, customerId: invoice.customerId, period: { in: periods }, ...notExtraBill },
  });
  const customer = await prisma.customer.findUniqueOrThrow({ where: { id: invoice.customerId } });
  let total = invoiceTotal(invoice);
  let count = 1;
  for (const period of periods) {
    const inv = existing.find((e) => e.period === period);
    if (inv && !PAYABLE_STATUSES.includes(inv.status)) continue; // already paid or cancelled
    const cost = inv ? invoiceTotal(inv) : (await monthBreakdown(customer, price, period, tenant))?.totalAmount;
    if (cost === undefined) continue;
    total += cost;
    count++;
  }
  return { count, total };
}
