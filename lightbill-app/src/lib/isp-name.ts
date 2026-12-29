import prisma from '@/lib/prisma';

/** The ISP's own name for messages to its customers, who do not know "Light.Bill". */
export async function ispName(tenantId: string): Promise<string> {
  const tenant = await prisma.tenant.findUnique({ where: { id: tenantId }, select: { name: true } });
  return tenant?.name.trim() || 'ISP Anda';
}
