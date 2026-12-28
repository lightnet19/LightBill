import prisma from '@/lib/prisma';
import { startOfZonedDay, zonedParts } from '@/lib/time';

/** Bytes used this calendar month (ISP timezone) over all RADIUS sessions. */
export async function monthlyRadiusUsage(customerId: string): Promise<bigint> {
  const { year, month } = zonedParts(new Date());
  const sum = await prisma.radiusSession.aggregate({
    where: { customerId, startTime: { gte: startOfZonedDay({ year, month, day: 1 }) } },
    _sum: { bytesIn: true, bytesOut: true },
  });
  return (sum._sum.bytesIn ?? BigInt(0)) + (sum._sum.bytesOut ?? BigInt(0));
}
