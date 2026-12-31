import prisma from '@/lib/prisma';
import { appTimezone } from '@/lib/time';

/** The timezone of an ISP from its record. */
export const zoneOf = (tenant: { timezone: string | null }): string => tenant.timezone || appTimezone();

/** The timezone of an ISP whose record is not at hand. */
export async function tenantZone(tenantId: string): Promise<string> {
  const tenant = await prisma.tenant.findUnique({ where: { id: tenantId }, select: { timezone: true } });
  return zoneOf(tenant ?? { timezone: null });
}
