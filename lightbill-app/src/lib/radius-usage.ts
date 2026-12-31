import { tenantZone } from '@/lib/tenant-zone';
import prisma from '@/lib/prisma';
import { startOfZonedDay, zonedParts } from '@/lib/time';

const ZERO = BigInt(0);

/**
 * Add traffic to the customer's current month (ISP timezone). A PPPoE session
 * can last for months, so usage is booked as it is reported instead of by the
 * month its session began in.
 */
export async function bookRadiusUsage(customer: { id: string; tenantId: string }, upload: bigint, download: bigint): Promise<void> {
  if (upload <= ZERO && download <= ZERO) return;
  const { year, month } = zonedParts(new Date(), await tenantZone(customer.tenantId));
  await prisma.monthlyUsage.upsert({
    where: { customerId_month_year: { customerId: customer.id, month, year } },
    create: { customerId: customer.id, tenantId: customer.tenantId, month, year, totalBytesIn: download, totalBytesOut: upload },
    update: { totalBytesIn: { increment: download }, totalBytesOut: { increment: upload } },
  });
}

/** Bytes used this calendar month (ISP timezone). */
export async function monthlyUsage(customerId: string): Promise<{ download: bigint; upload: bigint; total: bigint }> {
  const customer = await prisma.customer.findUnique({ where: { id: customerId }, select: { tenantId: true } });
  if (!customer) return { download: ZERO, upload: ZERO, total: ZERO };
  const tz = await tenantZone(customer.tenantId);
  const { year, month } = zonedParts(new Date(), tz);
  const [booked, sessions] = await Promise.all([
    prisma.monthlyUsage.findUnique({ where: { customerId_month_year: { customerId, month, year } } }),
    // In the month of the upgrade to booked usage, the part before it is only here.
    prisma.radiusSession.aggregate({
      where: { customerId, startTime: { gte: startOfZonedDay({ year, month, day: 1 }, tz) } },
      _sum: { bytesIn: true, bytesOut: true },
    }),
  ]);
  const a = { download: booked?.totalBytesIn ?? ZERO, upload: booked?.totalBytesOut ?? ZERO };
  const b = { download: sessions._sum.bytesOut ?? ZERO, upload: sessions._sum.bytesIn ?? ZERO };
  const used = a.download + a.upload >= b.download + b.upload ? a : b;
  return { ...used, total: used.download + used.upload };
}
