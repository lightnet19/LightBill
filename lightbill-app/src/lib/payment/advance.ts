/**
 * Paying months in advance: the bill being paid plus the following months,
 * created now if they do not exist yet. Shared by online checkout and
 * transfer-receipt upload.
 *
 * A new month costs the full current package price with the ISP's tax and fee.
 * It is never copied from the bill being paid, which may be prorated or
 * discounted.
 */
import type { Invoice, Tenant } from '@prisma/client';
import prisma from '@/lib/prisma';
import { buildInvoiceBreakdown } from '@/lib/billing';
import { isUniqueViolation } from '@/lib/prisma-errors';
import { invoiceTotal, PAYABLE_STATUSES } from '@/lib/payment/settle-invoice';
import { addMonths, daysInMonth, endOfZonedDay, periodOf, zonedParts } from '@/lib/time';

type BillingSettings = Pick<Tenant, 'enablePPN' | 'ppnRate' | 'ppnType' | 'enableAdminFee' | 'adminFeeType' | 'adminFeeValue'>;

/** A full month of the package as the monthly billing job would charge it. */
export function fullMonthBreakdown(price: number, tenant: BillingSettings) {
  return buildInvoiceBreakdown(price, new Date(), '2000-01', {
    enableProrata: false,
    enableTax: tenant.enablePPN,
    taxRate: tenant.ppnRate,
    taxType: tenant.ppnType as 'inclusive' | 'exclusive',
    enableAdminFee: tenant.enableAdminFee,
    adminFeeType: tenant.adminFeeType as 'flat' | 'percent',
    adminFeeValue: tenant.adminFeeValue,
  });
}

export const parseAdvanceMonths = (raw: unknown) => Math.min(Math.max(Math.floor(Number(raw) || 0), 0), 12);

export async function invoicesWithAdvance(invoice: Invoice, months: number, price: number, tenant: BillingSettings) {
  const invoices: Invoice[] = [invoice];
  const [year, month] = invoice.period.split('-').map(Number);
  const due = zonedParts(new Date(invoice.dueDate));

  for (let i = 1; i <= months; i++) {
    const period = periodOf(addMonths({ year, month }, i));
    const where = { tenantId: invoice.tenantId, customerId: invoice.customerId, period };
    let next = await prisma.invoice.findFirst({ where });
    if (!next) {
      const dueMonth = addMonths(due, i);
      const day = Math.min(due.day, daysInMonth(dueMonth.year, dueMonth.month)); // 31 Jan -> 28 Feb
      const b = fullMonthBreakdown(price, tenant);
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
            dueDate: endOfZonedDay({ ...dueMonth, day }),
          },
        });
      } catch (err) {
        // Created concurrently by another request: use that invoice.
        if (!isUniqueViolation(err)) throw err;
        next = await prisma.invoice.findFirst({ where });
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
    where: { tenantId: invoice.tenantId, customerId: invoice.customerId, period: { in: periods } },
  });
  const full = fullMonthBreakdown(price, tenant).totalAmount;
  let total = invoiceTotal(invoice);
  let count = 1;
  for (const period of periods) {
    const inv = existing.find((e) => e.period === period);
    if (inv && !PAYABLE_STATUSES.includes(inv.status)) continue; // already paid or cancelled
    total += inv ? invoiceTotal(inv) : full;
    count++;
  }
  return { count, total };
}
