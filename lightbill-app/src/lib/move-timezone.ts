import prisma from '@/lib/prisma';
import { endOfZonedDay, startOfZonedDay, zonedParts } from '@/lib/time';

/** The same calendar date and time of day-end in another zone, or null when nothing has to change. */
function moved(at: Date, from: string, to: string): Date | null {
  const day = zonedParts(at, from);
  // Deadlines are the last moment of their day.
  if (endOfZonedDay(day, from).getTime() === at.getTime()) return endOfZonedDay(day, to);
  const there = zonedParts(at, to);
  if (there.year === day.year && there.month === day.month && there.day === day.day) return null;
  return new Date(startOfZonedDay(day, to).getTime() + 7 * 3600_000);
}

/**
 * An ISP moves to another timezone: due dates, activation dates and other dates
 * people typed keep the day they had. Left alone, a bill due 20 May in Jakarta
 * would read 21 May in Makassar, and customers would be billed on another day.
 * Moments that merely happened (payments, logs) are not touched.
 */
export async function moveTimezone(tenantId: string, from: string, to: string): Promise<void> {
  await prisma.$transaction(async (tx) => {
    const own = { tenantId };
    const columns: { values: () => Promise<(Date | null)[]>; set: (old: Date, next: Date) => Promise<unknown>; deadline?: true }[] = [
      { deadline: true, values: async () => (await tx.invoice.groupBy({ by: ['dueDate'], where: own })).map((r) => r.dueDate), set: (old, dueDate) => tx.invoice.updateMany({ where: { ...own, dueDate: old }, data: { dueDate } }) },
      { deadline: true, values: async () => (await tx.customer.groupBy({ by: ['gracePeriodUntil'], where: own })).map((r) => r.gracePeriodUntil), set: (old, gracePeriodUntil) => tx.customer.updateMany({ where: { ...own, gracePeriodUntil: old }, data: { gracePeriodUntil } }) },
      { values: async () => (await tx.customer.groupBy({ by: ['activatedAt'], where: own })).map((r) => r.activatedAt), set: (old, activatedAt) => tx.customer.updateMany({ where: { ...own, activatedAt: old }, data: { activatedAt } }) },
      { values: async () => (await tx.customer.groupBy({ by: ['installDate'], where: own })).map((r) => r.installDate), set: (old, installDate) => tx.customer.updateMany({ where: { ...own, installDate: old }, data: { installDate } }) },
      { values: async () => (await tx.expense.groupBy({ by: ['date'], where: own })).map((r) => r.date), set: (old, date) => tx.expense.updateMany({ where: { ...own, date: old }, data: { date } }) },
      { values: async () => (await tx.deviceAsset.groupBy({ by: ['purchaseDate'], where: own })).map((r) => r.purchaseDate), set: (old, purchaseDate) => tx.deviceAsset.updateMany({ where: { ...own, purchaseDate: old }, data: { purchaseDate } }) },
      { values: async () => (await tx.deviceAsset.groupBy({ by: ['warrantyExpiry'], where: own })).map((r) => r.warrantyExpiry), set: (old, warrantyExpiry) => tx.deviceAsset.updateMany({ where: { ...own, warrantyExpiry: old }, data: { warrantyExpiry } }) },
    ];
    for (const { values, set, deadline } of columns) {
      const changes = (await values()).flatMap((old) => {
        // A due date that is not the end of a day is a moment (a voucher order).
        if (!old || (deadline && endOfZonedDay(zonedParts(old, from), from).getTime() !== old.getTime())) return [];
        const next = moved(old, from, to);
        return next && next.getTime() !== old.getTime() ? [{ old, next }] : [];
      });
      // Later dates first when moving later (and the reverse), so that a moved
      // value is never taken for one that still has to move.
      changes.sort((a, b) => (a.next > a.old ? b.old.getTime() - a.old.getTime() : a.old.getTime() - b.old.getTime()));
      for (const { old, next } of changes) await set(old, next);
    }
    await tx.tenant.update({ where: { id: tenantId }, data: { timezone: to } });
  }, { timeout: 120_000, maxWait: 10_000 });
}
