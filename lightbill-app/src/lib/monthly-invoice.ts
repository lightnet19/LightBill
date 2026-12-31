/**
 * One subscriber's bill for one month, used by the monthly billing job, the
 * staff "generate" action and the return from a temporary stop.
 *
 * A customer on a temporary stop ("berhenti sementara") is not billed for the
 * days of the stop: a month stopped entirely has no bill, a month stopped in
 * part is charged for the active days. The stops are kept on the customer as a
 * JSON list of { from, to } (to = null while the stop lasts).
 */
import { tenantZone, zoneOf } from '@/lib/tenant-zone';
import type { Customer, Package, Tenant } from '@prisma/client';
import prisma from '@/lib/prisma';
import { buildInvoiceBreakdown, notExtraBill, type BillingBreakdown } from '@/lib/billing';
import { isUniqueViolation } from '@/lib/prisma-errors';
import { applyAccumulatedReferralDiscounts, discountedInvoiceData, releaseReferralCredit } from '@/lib/referral-service';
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
export function activeDays(period: string, stops: Suspension[], tz: string): { active: number; total: number } {
  const [year, month] = period.split('-').map(Number);
  const total = daysInMonth(year, month);
  let active = 0;
  for (let day = 1; day <= total; day++) {
    const start = startOfZonedDay({ year, month, day }, tz);
    const end = endOfZonedDay({ year, month, day }, tz);
    const stopped = stops.some((s) => new Date(s.from) <= start && (s.to === null || new Date(s.to) >= end));
    if (!stopped) active++;
  }
  return { active, total };
}

export type BillingSettings = Pick<Tenant, 'enablePPN' | 'ppnRate' | 'ppnType' | 'enableAdminFee' | 'adminFeeType' | 'adminFeeValue' | 'timezone'>;

export function billingOptions(tenant: BillingSettings): BillingOptions {
  return {
    timezone: zoneOf(tenant),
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
function breakdownFor(cust: { package: { price: number } }, period: string, activation: Date, options: BillingOptions, stops: Suspension[]): BillingBreakdown | null {
  const { active, total } = activeDays(period, stops, options.timezone);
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

/** What a month not billed yet costs this customer; null when they are stopped throughout. */
export async function monthBreakdown(cust: Customer, price: number, period: string, tenant: BillingSettings): Promise<BillingBreakdown | null> {
  return breakdownFor({ package: { price } }, period, cust.activatedAt || cust.installDate, billingOptions(tenant), await suspensionsOf(cust));
}

const customerSince = (c: Customer) => (c.activatedAt && c.activatedAt < c.installDate ? c.activatedAt : c.installDate);

/** The time before someone became a customer, as a stop: those days were not used either. */
const beforeStart = (c: Customer, tz: string): Suspension => ({
  from: new Date(0).toISOString(),
  to: new Date(startOfZonedDay(zonedParts(customerSince(c), tz), tz).getTime() - 1).toISOString(),
});

/**
 * A bill for part of a month, by days: made when a customer leaves. Its note
 * says how many days it covers, so that whoever bills the month later (they
 * may come back) charges only the days not covered yet.
 */
const PARTIAL = /^Hari terpakai: ditagih (\d+) dari/;
const partialDays = (inv: { prorataNote: string | null }) => Number(PARTIAL.exec(inv.prorataNote ?? '')?.[1] ?? 0);

function daysBreakdown(cust: Subscriber, period: string, days: number, options: BillingOptions): BillingBreakdown {
  const [year, month] = period.split('-').map(Number);
  const total = daysInMonth(year, month);
  const price = cust.package.price;
  const b = buildInvoiceBreakdown(Math.round((price * days) / total), new Date(), period, { ...options, enableProrata: false });
  return { ...b, amount: price, prorataFactor: Number((days / total).toFixed(4)), prorataNote: `Hari terpakai: ditagih ${days} dari ${total} hari` };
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

/**
 * Create the month's bill. False when it exists already or nothing is owed.
 * `final`: the customer is leaving, so the bill covers the days used.
 */
export async function createMonthlyInvoice(cust: Subscriber, period: string, dueDate: Date, activation: Date, options: BillingOptions, final = false): Promise<boolean> {
  const tz = options.timezone;
  const bills = await prisma.invoice.findMany({ where: { tenantId: cust.tenantId, customerId: cust.id, period, ...notExtraBill } });
  if (bills.some((inv) => !partialDays(inv))) return false;

  // Never a month from before the customer existed (postpaid bills the
  // previous month, also for someone installed only days ago).
  if (period < periodOf(zonedParts(customerSince(cust), tz))) return false;

  // Prepaid pays ahead: nothing to sell for a month the customer is away in.
  // Their bill for the rest of the month follows when they return.
  if (isSuspended(cust) && cust.paymentType === 'prabayar' && period >= periodOf(zonedParts(new Date(), tz))) return false;

  const stops = await suspensionsOf(cust);
  let breakdown: BillingBreakdown | null;
  if (final || bills.length > 0) {
    // By days, less those on earlier partial bills. A held one is charged anew.
    const covered = bills.filter((inv) => inv.status !== 'isolir').reduce((sum, inv) => sum + partialDays(inv), 0);
    const days = activeDays(period, [beforeStart(cust, tz), ...stops], tz).active - covered;
    if (days <= 0) return false;
    breakdown = daysBreakdown(cust, period, days, options);
    const held = bills.find((inv) => inv.status === 'isolir');
    if (held) {
      await reprice(held, breakdown, dueDate);
      return true;
    }
  } else {
    breakdown = breakdownFor(cust, period, activation, options, stops);
  }
  if (!breakdown) return false;
  const price = breakdown;
  const periodKey = bills.some((inv) => inv.periodKey) ? null : period;

  try {
    await prisma.$transaction(async (tx) => {
      const invoice = await tx.invoice.create({
        data: { tenantId: cust.tenantId, customerId: cust.id, period, periodKey, ...priceFields(price), status: 'terbit', dueDate },
      });
      const ref = await applyAccumulatedReferralDiscounts(tx, cust.id, cust.tenantId, invoice.id, price.totalAmount);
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
export function billingDay(cust: Pick<Customer, 'billingMode' | 'billingDayFixed' | 'activatedAt' | 'installDate' | 'createdAt'>, tz: string): number {
  if (cust.billingMode !== 'CYCLE') return cust.billingDayFixed || 1;
  return zonedParts(new Date(cust.activatedAt || cust.installDate || cust.createdAt), tz).day;
}

const isBilled = (c: Customer) => c.status === 'active' || c.status === 'isolir';

/** Period of the first bill the monthly job makes on or after `from`. */
function nextBilledPeriod(cust: Customer, from: DateParts, tz: string): string {
  const billDay = billingDay(cust, tz);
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
  if (!isBilled(before) || !isBilled(cust) || cust.pppoeUser?.startsWith(HOTSPOT_USER_PREFIX)) return [];

  const tz = zoneOf(cust.tenant);
  const today = zonedParts(new Date(), tz);
  // The job may have run today already: the new schedule counts from tomorrow.
  const until = nextBilledPeriod(cust, addDays(today, 1), tz);
  const dueDate = endOfZonedDay(addDays(today, cust.paymentType === 'prabayar' ? 3 : 5), tz);
  const created: string[] = [];
  let period = nextBilledPeriod(before, today, tz);
  while (period < until) {
    if (await createMonthlyInvoice(cust, period, dueDate, cust.activatedAt || cust.installDate, billingOptions(cust.tenant))) created.push(period);
    const [year, month] = period.split('-').map(Number);
    period = periodOf(addMonths({ year, month }, 1));
  }
  return created;
}

/**
 * Fields for a customer who is made inactive now. Kept as a stop, so that a
 * return is not charged for the days away. One already on a temporary stop
 * stays stopped since then.
 */
export async function startInactive(c: Customer) {
  const stops = await suspensionsOf(c);
  return {
    suspendType: null,
    suspensions: JSON.stringify(stops.some((s) => s.to === null) ? stops : [...stops, { from: new Date().toISOString(), to: null }]),
  };
}

/**
 * Fields that close the stop of an inactive customer who returns; null when
 * there is none (a new customer switched on for the first time).
 *
 * Departures used not to be recorded. Someone who left then was last served in
 * the last month with a bill: the months since are the stop.
 */
export async function endInactive(c: Customer) {
  const tz = await tenantZone(c.tenantId);
  const stops = parseSuspensions(c.suspensions);
  const now = new Date().toISOString();
  if (!stops.some((s) => s.to === null)) {
    const last = await prisma.invoice.findFirst({
      where: { customerId: c.id, periodKey: { lte: periodOf(zonedParts(new Date(), tz)) }, status: { not: 'isolir' } },
      orderBy: { periodKey: 'desc' },
    });
    if (!last && !c.activatedAt) return null;
    let from = startOfZonedDay(zonedParts(customerSince(c), tz), tz);
    if (last) {
      const [year, month] = last.period.split('-').map(Number);
      from = startOfZonedDay({ ...addMonths({ year, month }, 1), day: 1 }, tz);
    }
    if (from.toISOString() >= now) return null;
    stops.push({ from: from.toISOString(), to: null });
  }
  return { suspensions: JSON.stringify(stops.map((s) => (s.to === null ? { ...s, to: now } : s))) };
}

/**
 * Hold the open subscription bills of this month (or the next one) onwards:
 * months opened ahead for an advance payment are not owed by someone who
 * stops. One-off bills (installation, equipment) stay owed.
 */
export async function holdOpenBills(customerId: string, from: 'this month' | 'next month'): Promise<void> {
  const { tenant } = await prisma.customer.findUniqueOrThrow({ where: { id: customerId }, select: { tenant: { select: { timezone: true } } } });
  const current = periodOf(zonedParts(new Date(), zoneOf(tenant)));
  await prisma.invoice.updateMany({
    where: {
      customerId,
      period: from === 'this month' ? { gte: current } : { gt: current },
      status: { in: ['draft', ...PAYABLE_STATUSES] },
      OR: [{ periodKey: { not: null } }, { prorataNote: { startsWith: 'Hari terpakai' } }],
    },
    data: { status: 'isolir' },
  });
}

/** Charge an existing bill for the active days of its month and open it again. */
async function reprice({ id }: { id: string }, price: BillingBreakdown, dueDate: Date) {
  await prisma.$transaction(async (tx) => {
    const inv = await tx.invoice.findUniqueOrThrow({ where: { id } });
    if (inv.status === 'lunas') return; // paid meanwhile
    // Referral credit is taken anew: a smaller bill leaves some for the next.
    const discount = Math.min(await releaseReferralCredit(tx, inv), price.totalAmount);
    const ref = await applyAccumulatedReferralDiscounts(tx, inv.customerId, inv.tenantId, id, price.totalAmount - discount);
    await tx.invoice.update({
      where: { id },
      data: { ...priceFields(price), status: 'terbit', dueDate, ...discountedInvoiceData({ discountAmount: discount + ref.discountAmount, finalAmount: ref.finalAmount }) },
    });
  });
}

/**
 * The last bills of a customer who was just made inactive: every month their
 * schedule had not billed yet, up to today, for the days used. Returns the
 * periods billed or adjusted.
 */
export async function billFinalUsage(before: Customer, customerId: string): Promise<string[]> {
  const cust = await prisma.customer.findUniqueOrThrow({ where: { id: customerId }, include: { package: true, tenant: true } });
  if (!cust.tenant.billUsageOnStop || !isBilled(before) || cust.pppoeUser?.startsWith(HOTSPOT_USER_PREFIX)) return [];

  const tz = zoneOf(cust.tenant);
  const today = zonedParts(new Date(), tz);
  // Entered and withdrawn on the same day: a mistake, not a day of use.
  if (customerSince(cust) >= startOfZonedDay(today, tz)) return [];

  const options = billingOptions(cust.tenant);
  const prepaid = cust.paymentType === 'prabayar';
  const current = periodOf(today);
  const dueDate = endOfZonedDay(addDays(today, prepaid ? 3 : 5), tz);
  const stops = parseSuspensions(cust.suspensions);
  const began = isSuspended(before) ? periodOf(zonedParts(new Date(stops.at(-1)!.from), tz)) : current;
  const billed = new Set<string>();

  // Whole-month bills for days no longer used shrink to the used ones: those
  // held since a temporary stop, and a postpaid bill open for this month.
  const whole = await prisma.invoice.findMany({
    where: {
      customerId, periodKey: { gte: began, lte: current },
      OR: [{ status: 'isolir' }, ...(prepaid ? [] : [{ periodKey: current, status: { in: [...PAYABLE_STATUSES] } }])],
    },
  });
  for (const inv of whole.filter((i) => !partialDays(i))) {
    const days = activeDays(inv.period, [beforeStart(cust, tz), ...stops], tz).active;
    if (days === 0) continue;
    await reprice(inv, daysBreakdown(cust, inv.period, days, options), dueDate);
    billed.add(inv.period);
  }

  // Then every month not billed (in full) yet.
  const next = nextBilledPeriod(before, today, tz);
  let period = isSuspended(before) && began < next ? began : next;
  while (period <= current) {
    if (await createMonthlyInvoice(cust, period, dueDate, cust.installDate, options, true)) billed.add(period);
    const [year, month] = period.split('-').map(Number);
    period = periodOf(addMonths({ year, month }, 1));
  }
  return [...billed].sort();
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
  const tz = zoneOf(cust.tenant);
  const today = zonedParts(new Date(), tz);
  const period = periodOf(today);
  const prepaid = cust.paymentType === 'prabayar';
  const dueDate = endOfZonedDay(addDays(today, prepaid ? 3 : 5), tz);

  // periodKey marks subscription months; other bills (installation, vouchers) stay.
  const open = await prisma.invoice.findMany({ where: { customerId, periodKey: { not: null }, status: { in: [...PAYABLE_STATUSES] } } });
  const skipped = open.filter((inv) => /^\d{4}-\d{2}$/.test(inv.period) && activeDays(inv.period, stops, tz).active === 0).map((inv) => inv.id);
  if (skipped.length > 0) await prisma.invoice.updateMany({ where: { id: { in: skipped } }, data: { status: 'isolir' } });

  /** Put a held bill back, for the active days of its month. */
  const reopen = async (inv: { id: string; period: string; prorataNote: string | null }) => {
    if (partialDays(inv)) return createMonthlyInvoice(cust, inv.period, dueDate, activation, options);
    const price = breakdownFor(cust, inv.period, activation, options, stops);
    if (price) await reprice(inv, price, dueDate);
  };

  // Left and back within this month: an unpaid bill for the days until then
  // waits, and is charged with the rest of the month.
  const partial = (await prisma.invoice.findMany({ where: { customerId, period, status: { in: [...PAYABLE_STATUSES] } } })).filter(partialDays);
  if (partial.length > 0) await prisma.invoice.updateMany({ where: { id: { in: partial.map((i) => i.id) } }, data: { status: 'isolir' } });

  // Referral credit on held bills is free again: for those reopened below, or
  // for the next bill when their month is never charged.
  await prisma.$transaction(async (tx) => {
    const held = await tx.invoice.findMany({ where: { customerId, status: 'isolir', discountAmount: { gt: 0 } } });
    for (const inv of held) await releaseReferralCredit(tx, inv);
  });

  // Held when the stop began, in a month that has passed since: the days used
  // before the stop are still owed. Months held by an earlier stop stay as is.
  const began = stops.at(-1);
  if (began) {
    const earlier = await prisma.invoice.findMany({
      where: { customerId, status: 'isolir', period: { gte: periodOf(zonedParts(new Date(began.from), tz)), lt: period }, OR: [{ periodKey: { not: null } }, { prorataNote: { startsWith: 'Hari terpakai' } }] },
    });
    for (const inv of earlier) await reopen(inv);

    // Prepaid and stopped before that month's billing day: no bill was held,
    // but the days used before the stop are owed just the same.
    const from = zonedParts(new Date(began.from), tz);
    const stoppedIn = periodOf(from);
    if (cust.tenant.billUsageOnStop && prepaid && stoppedIn < period && periodOf(zonedParts(cust.installDate, tz)) < stoppedIn
      && from.day < Math.min(billingDay(cust, tz), daysInMonth(from.year, from.month))) {
      await createMonthlyInvoice(cust, stoppedIn, dueDate, activation, options);
    }
  }

  // Months opened ahead are for sale again.
  await prisma.invoice.updateMany({ where: { customerId, periodKey: { gt: period }, status: 'isolir' }, data: { status: 'terbit' } });

  const current = await prisma.invoice.findFirst({ where: { customerId, periodKey: period, status: 'isolir' } });
  if (current && !partialDays(current)) {
    await reopen(current);
  } else if (prepaid && Math.min(billingDay(cust, tz), daysInMonth(today.year, today.month)) <= today.day) {
    await createMonthlyInvoice(cust, period, dueDate, activation, options);
  }
}

