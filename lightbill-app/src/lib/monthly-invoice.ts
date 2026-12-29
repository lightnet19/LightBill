/**
 * One subscriber's bill for one month, used by the monthly billing job, the
 * staff "generate" action and the return from a temporary stop.
 *
 * A customer on a temporary stop ("berhenti sementara") is not billed for the
 * days of the stop: a month stopped entirely has no bill, a month stopped in
 * part is charged for the active days. The stops are kept on the customer as a
 * JSON list of { from, to } (to = null while the stop lasts).
 */
import type { Customer, Package, Tenant } from '@prisma/client';
import prisma from '@/lib/prisma';
import { buildInvoiceBreakdown, type BillingBreakdown } from '@/lib/billing';
import { isUniqueViolation } from '@/lib/prisma-errors';
import { applyAccumulatedReferralDiscounts, discountedInvoiceData } from '@/lib/referral-service';
import { PAYABLE_STATUSES } from '@/lib/payment/settle-invoice';
import { HOTSPOT_USER_PREFIX } from '@/lib/hotspot-customer';
import { addDays, addMonths, daysInMonth, endOfZonedDay, periodOf, startOfZonedDay, zonedParts, type DateParts } from '@/lib/time';

export interface Suspension { from: string; to: string | null }
export type BillingOptions = Parameters<typeof buildInvoiceBreakdown>[3];
type Subscriber = Customer & { package: Package };

export const isSuspended = (c: Pick<Customer, 'status' | 'suspendType'>) =>
  c.status === 'isolir' && c.suspendType === 'sementara';

export function parseSuspensions(raw: string | null): Suspension[] {
  if (!raw) return [];
  try {
    const list: unknown = JSON.parse(raw);
    return Array.isArray(list) ? list.filter((s): s is Suspension => typeof s?.from === 'string') : [];
  } catch {
    return [];
  }
}

/**
 * The customer's stops. One that began before this list existed is dated by
 * the activity log; without a log entry it counts as always stopped, because
 * billing a stopped customer is the worse mistake.
 */
export async function suspensionsOf(c: Customer): Promise<Suspension[]> {
  const list = parseSuspensions(c.suspensions);
  if (!isSuspended(c) || list.some((s) => s.to === null)) return list;
  const log = await prisma.activityLog.findFirst({
    where: {
      tenantId: c.tenantId,
      action: 'customer_suspend_temporary',
      detail: { startsWith: `Menghentikan sementara layanan pelanggan ${c.name}.` },
    },
    orderBy: { createdAt: 'desc' },
  });
  return [...list, { from: (log?.createdAt ?? new Date(0)).toISOString(), to: null }];
}

/** Days of the month on which the service was not stopped the whole day. */
export function activeDays(period: string, stops: Suspension[]): { active: number; total: number } {
  const [year, month] = period.split('-').map(Number);
  const total = daysInMonth(year, month);
  let active = 0;
  for (let day = 1; day <= total; day++) {
    const start = startOfZonedDay({ year, month, day });
    const end = endOfZonedDay({ year, month, day });
    const stopped = stops.some((s) => new Date(s.from) <= start && (s.to === null || new Date(s.to) >= end));
    if (!stopped) active++;
  }
  return { active, total };
}

export function billingOptions(tenant: Tenant): BillingOptions {
  return {
    enableProrata: false,
    enableTax: tenant.enablePPN,
    taxRate: tenant.ppnRate,
    taxType: tenant.ppnType as 'inclusive' | 'exclusive',
    enableAdminFee: tenant.enableAdminFee,
    adminFeeType: tenant.adminFeeType as 'flat' | 'percent',
    adminFeeValue: tenant.adminFeeValue,
  };
}

/** What the month costs, or null when it was stopped entirely. */
function breakdownFor(cust: Subscriber, period: string, activation: Date, options: BillingOptions, stops: Suspension[]): BillingBreakdown | null {
  const { active, total } = activeDays(period, stops);
  if (active === 0) return null;
  const price = cust.package.price;
  if (active === total) return buildInvoiceBreakdown(price, activation, period, options);
  const b = buildInvoiceBreakdown(Math.round((price * active) / total), activation, period, options);
  const note = `Berhenti sementara: ditagih ${active} dari ${total} hari`;
  return {
    ...b,
    amount: price,
    prorataFactor: Number(((b.prorataFactor * active) / total).toFixed(4)),
    prorataNote: b.prorataFactor === 1 ? note : `${b.prorataNote}. ${note}`,
  };
}

const priceFields = (b: BillingBreakdown) => ({
  amount: b.amount,
  baseAmount: b.baseAmount,
  taxRate: b.taxRate,
  taxAmount: b.taxAmount,
  taxType: b.taxType,
  adminFee: b.adminFee,
  totalAmount: b.totalAmount,
  prorataFactor: b.prorataFactor,
  prorataNote: b.prorataNote,
});

/** Create the month's bill. False when it exists already or nothing is owed. */
export async function createMonthlyInvoice(cust: Subscriber, period: string, dueDate: Date, activation: Date, options: BillingOptions): Promise<boolean> {
  const exist = await prisma.invoice.findFirst({ where: { tenantId: cust.tenantId, customerId: cust.id, period } });
  if (exist) return false;

  // Never a month from before the customer existed (postpaid bills the
  // previous month, also for someone installed only days ago).
  const since = [cust.installDate, ...(cust.activatedAt ? [cust.activatedAt] : [])].sort((a, b) => a.getTime() - b.getTime())[0];
  if (period < periodOf(zonedParts(since))) return false;

  // Prepaid pays ahead: nothing to sell for a month the customer is away in.
  // Their bill for the rest of the month follows when they return.
  if (isSuspended(cust) && cust.paymentType === 'prabayar' && period >= periodOf(zonedParts(new Date()))) return false;

  const breakdown = breakdownFor(cust, period, activation, options, await suspensionsOf(cust));
  if (!breakdown) return false;

  try {
    await prisma.$transaction(async (tx) => {
      const invoice = await tx.invoice.create({
        data: { tenantId: cust.tenantId, customerId: cust.id, period, periodKey: period, ...priceFields(breakdown), status: 'terbit', dueDate },
      });
      const ref = await applyAccumulatedReferralDiscounts(tx, cust.id, cust.tenantId, invoice.id, breakdown.totalAmount);
      if (ref.discountAmount > 0) {
        await tx.invoice.update({ where: { id: invoice.id }, data: discountedInvoiceData(ref) });
      }
    });
    return true;
  } catch (err) {
    if (isUniqueViolation(err)) return false; // created by a concurrent run
    throw err;
  }
}

/** Day of the month the customer is billed on (may exceed the month's length). */
export function billingDay(cust: Pick<Customer, 'billingMode' | 'billingDayFixed' | 'activatedAt' | 'installDate' | 'createdAt'>): number {
  if (cust.billingMode !== 'CYCLE') return cust.billingDayFixed || 1;
  return zonedParts(new Date(cust.activatedAt || cust.installDate || cust.createdAt)).day;
}

/** Period of the first bill the monthly job makes on or after `from`. */
function nextBilledPeriod(cust: Customer, from: DateParts): string {
  const billDay = billingDay(cust);
  let day = from;
  while (day.day !== Math.min(billDay, daysInMonth(day.year, day.month))) day = addDays(day, 1);
  return periodOf(cust.paymentType === 'prabayar' ? day : addMonths(day, -1));
}

/**
 * After an edit of the payment type or billing day: bill the months that the
 * old schedule was still going to bill and the new one starts after (postpaid
 * to prepaid, or an earlier billing day). Returns the periods billed.
 */
export async function billSkippedMonths(before: Customer, customerId: string): Promise<string[]> {
  const cust = await prisma.customer.findUniqueOrThrow({ where: { id: customerId }, include: { package: true, tenant: true } });
  const billed = (c: Customer) => c.status === 'active' || c.status === 'isolir';
  if (!billed(before) || !billed(cust) || cust.pppoeUser?.startsWith(HOTSPOT_USER_PREFIX)) return [];

  const today = zonedParts(new Date());
  // The job may have run today already: the new schedule counts from tomorrow.
  const until = nextBilledPeriod(cust, addDays(today, 1));
  const dueDate = endOfZonedDay(addDays(today, cust.paymentType === 'prabayar' ? 3 : 5));
  const created: string[] = [];
  let period = nextBilledPeriod(before, today);
  while (period < until) {
    if (await createMonthlyInvoice(cust, period, dueDate, cust.activatedAt || cust.installDate, billingOptions(cust.tenant))) created.push(period);
    const [year, month] = period.split('-').map(Number);
    period = periodOf(addMonths({ year, month }, 1));
  }
  return created;
}

/** Fields that start a temporary stop now. */
export function startSuspension(c: Customer) {
  const stops = parseSuspensions(c.suspensions);
  return {
    status: 'isolir',
    suspendType: 'sementara',
    ...(isSuspended(c) ? {} : { suspensions: JSON.stringify([...stops, { from: new Date().toISOString(), to: null }]) }),
  };
}

/** Fields that end the temporary stop now. */
export async function endSuspension(c: Customer) {
  const now = new Date().toISOString();
  const stops = (await suspensionsOf(c)).map((s) => (s.to === null ? { ...s, to: now } : s));
  return { suspendType: null, suspensions: JSON.stringify(stops) };
}

/**
 * Bills after a customer returned: open bills for months stopped entirely are
 * skipped, and the current month is charged for its active days. Postpaid
 * customers get that bill from the monthly job; prepaid ones need it now when
 * their billing day has already passed.
 */
export async function settleBillsAfterReturn(customerId: string): Promise<void> {
  const cust = await prisma.customer.findUniqueOrThrow({ where: { id: customerId }, include: { package: true, tenant: true } });
  const stops = parseSuspensions(cust.suspensions);
  const options = billingOptions(cust.tenant);
  const activation = cust.activatedAt || cust.installDate;
  const today = zonedParts(new Date());
  const period = periodOf(today);
  const prepaid = cust.paymentType === 'prabayar';
  const dueDate = endOfZonedDay(addDays(today, prepaid ? 3 : 5));

  // periodKey marks subscription months; other bills (installation, vouchers) stay.
  const open = await prisma.invoice.findMany({ where: { customerId, periodKey: { not: null }, status: { in: [...PAYABLE_STATUSES] } } });
  const skipped = open.filter((inv) => /^\d{4}-\d{2}$/.test(inv.period) && activeDays(inv.period, stops).active === 0).map((inv) => inv.id);
  if (skipped.length > 0) await prisma.invoice.updateMany({ where: { id: { in: skipped } }, data: { status: 'isolir' } });

  /** Put a held bill back, for the active days of its month. */
  const reopen = async (inv: { id: string; period: string; discountAmount: number | null }) => {
    const price = breakdownFor(cust, inv.period, activation, options, stops);
    if (!price) return;
    const discountAmount = Math.min(inv.discountAmount ?? 0, price.totalAmount);
    await prisma.invoice.update({
      where: { id: inv.id },
      data: { ...priceFields(price), status: 'terbit', dueDate, ...discountedInvoiceData({ discountAmount, finalAmount: price.totalAmount - discountAmount }) },
    });
  };

  // Held when the stop began, in a month that has passed since: the days used
  // before the stop are still owed. Months held by an earlier stop stay as is.
  const began = stops.at(-1);
  if (began) {
    const earlier = await prisma.invoice.findMany({
      where: { customerId, status: 'isolir', periodKey: { gte: periodOf(zonedParts(new Date(began.from))), lt: period } },
    });
    for (const inv of earlier) await reopen(inv);
  }

  const current = await prisma.invoice.findFirst({ where: { customerId, periodKey: period, status: 'isolir' } });
  if (current) {
    await reopen(current);
  } else if (prepaid && Math.min(billingDay(cust), daysInMonth(today.year, today.month)) <= today.day) {
    await createMonthlyInvoice(cust, period, dueDate, activation, options);
  }
}

