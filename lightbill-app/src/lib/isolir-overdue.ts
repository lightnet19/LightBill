/**
 * Cut off one overdue bill's customer. Auto-isolir reads its list once and then
 * waits for a router per customer, so every write here checks the bill and the
 * customer as they are now: a payment or a grace period may have arrived.
 */
import prisma from '@/lib/prisma';
import { pushAccount } from '@/lib/router-account';

/** Marks the bill overdue and isolates its customer. False when there is nothing left to do. */
export async function cutOffOverdue(invoiceId: string, customerId: string, now: Date): Promise<boolean> {
  const bill = await prisma.invoice.updateMany({
    where: { id: invoiceId, status: { in: ['terbit', 'jatuh_tempo'] }, dueDate: { lt: now } },
    data: { status: 'jatuh_tempo' },
  });
  if (bill.count === 0) return false;

  // One statement, so a payment cannot slip in between the check and the change.
  const customer = await prisma.customer.updateMany({
    where: {
      id: customerId,
      status: 'active',
      OR: [{ gracePeriodUntil: null }, { gracePeriodUntil: { lt: now } }],
      invoices: { some: { id: invoiceId, status: 'jatuh_tempo' } },
    },
    data: { status: 'isolir' },
  });
  return customer.count === 1;
}

/** Tell the router, then undo it there if the customer paid while it was busy. */
export async function isolateOnRouter(customerId: string): Promise<{ ok: boolean; error?: string }> {
  const read = () => prisma.customer.findUniqueOrThrow({ where: { id: customerId }, include: { router: true, package: true } });
  const before = await read();
  if (before.status !== 'isolir') return { ok: true };
  const push = await pushAccount(before);
  const after = await read();
  return after.status === 'isolir' ? push : pushAccount(after);
}
