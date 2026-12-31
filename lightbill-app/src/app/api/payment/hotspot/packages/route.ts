import { callingCode } from '@/lib/phone-format';
import { localeOf } from '@/lib/tenant-zone';
import { NextRequest } from 'next/server';
import prisma from '@/lib/prisma';
import { limitByIp } from '@/lib/rate-limit';

/**
 * Public list of hotspot packages for the voucher purchase page.
 * Returns only what a buyer needs (no router or profile details).
 * `?tenant=<slug>` selects the ISP; without it the first tenant is used,
 * matching the default of POST /api/payment/hotspot/checkout.
 */
export async function GET(req: NextRequest) {
  const limited = await limitByIp(req, 'hotspot-packages', 60, 60_000);
  if (limited) return limited;

  const slug = req.nextUrl.searchParams.get('tenant');
  const tenant = slug
    ? await prisma.tenant.findUnique({ where: { slug }, select: { id: true, name: true, paymentGateway: true, timezone: true, country: true, currency: true, language: true } })
    : await prisma.tenant.findFirst({ orderBy: { createdAt: 'asc' }, select: { id: true, name: true, paymentGateway: true, timezone: true, country: true, currency: true, language: true } });
  if (!tenant) return Response.json({ error: 'ISP tidak ditemukan.' }, { status: 404 });

  const packages = await prisma.package.findMany({
    where: { tenantId: tenant.id, type: 'hotspot', isActive: true },
    select: { id: true, name: true, speed: true, price: true, validDays: true, description: true },
    orderBy: { price: 'asc' },
  });
  return Response.json({
    tenant: { id: tenant.id, name: tenant.name, paymentsEnabled: tenant.paymentGateway !== 'none', callingCode: callingCode(tenant.country), ...localeOf(tenant) },
    packages,
  });
}
