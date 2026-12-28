import prisma from '@/lib/prisma';
import { isUniqueViolation } from '@/lib/prisma-errors';

/**
 * Run `fn` only if no other run of the same job holds the lock. Prevents
 * overlapping cron runs (e.g. a slow run still going when the next trigger
 * fires, or two schedulers configured by mistake) from creating duplicate
 * invoices, provisioning ONTs twice, or isolating customers twice.
 *
 * The lock expires after `ttlMs` so a crashed run cannot block forever.
 */
export async function withCronLock<T>(name: string, ttlMs: number, fn: () => Promise<T>): Promise<{ ran: true; result: T } | { ran: false }> {
  const now = new Date();
  const lockedUntil = new Date(now.getTime() + ttlMs);

  let acquired = false;
  try {
    await prisma.cronLock.create({ data: { name, lockedUntil } });
    acquired = true;
  } catch (err) {
    if (!isUniqueViolation(err)) throw err;
    // Take over an expired lock atomically.
    const res = await prisma.cronLock.updateMany({ where: { name, lockedUntil: { lt: now } }, data: { lockedUntil } });
    acquired = res.count === 1;
  }
  if (!acquired) return { ran: false };

  try {
    return { ran: true, result: await fn() };
  } finally {
    await prisma.cronLock.deleteMany({ where: { name, lockedUntil } }) /* not a lock another run took over */;
  }
}
