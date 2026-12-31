import { buyerPhone, normalizePhone } from '@/lib/phone-format';
import { getServerBaseUrl } from '@/lib/server-url';
import { NextRequest } from 'next/server';
import { prisma } from '@/lib/prisma';
import { limitByIp } from '@/lib/rate-limit';
import { createHotspotOrder } from '@/lib/payment/hotspot-order';

export async function POST(req: NextRequest) {
  const limited = await limitByIp(req, 'hotspot-checkout', 10, 60000);
  if (limited) return limited;
  try {
    const body = await req.json();
    const { phone, packageId, routerId } = body;

    // Without a tenant the server's first ISP is meant (single-ISP servers).
    const tenant = body.tenantId
      ? await prisma.tenant.findUnique({ where: { id: String(body.tenantId) } })
      : await prisma.tenant.findFirst({ orderBy: { createdAt: 'asc' } });

    if (!phone || !packageId || (!body.tenantId && !tenant)) {
      return Response.json({ error: 'Tenant, nomor telepon, dan paket wajib ditentukan.' }, { status: 400 });
    }

    if (!tenant) return Response.json({ error: 'Tenant tidak ditemukan.' }, { status: 404 });
    const number = normalizePhone(String(phone), tenant.country);
    if (!number) return Response.json({ error: 'Nomor telepon tidak valid.' }, { status: 400 });
    const cleanPhone = buyerPhone(tenant.country === 'ID' ? String(phone).replace(/\D/g, '') : number, tenant.country);
    if (tenant.paymentGateway === 'none') {
      return Response.json({ error: 'Fitur pembayaran online tidak aktif.' }, { status: 400 });
    }

    const pkg = await prisma.package.findFirst({
      where: { id: String(packageId), tenantId: tenant.id, type: 'hotspot', isActive: true },
    });
    if (!pkg) return Response.json({ error: 'Paket hotspot tidak ditemukan.' }, { status: 404 });

    // A requested router must belong to this ISP (otherwise the request is
    // rejected below); without one, the ISP's first router is used.
    const router = await prisma.router.findFirst({
      where: { tenantId: tenant.id, ...(routerId ? { id: String(routerId) } : {}) },
      orderBy: { createdAt: 'asc' },
    });
    if (!router) return Response.json({ error: 'Tidak ada router aktif terdaftar untuk hotspot.' }, { status: 400 });

    const order = await createHotspotOrder({ tenant, pkg, routerId: router.id, phone: cleanPhone, origin: getServerBaseUrl(req, tenant) });
    if (!order.ok) return Response.json({ error: order.error }, { status: order.status });
    const { gateway, token, paymentUrl, invoiceId } = order;
    return Response.json({ success: true, gateway, token, paymentUrl, invoiceId });
  } catch (err) {
    console.error('[Hotspot Checkout Error]', err);
    return Response.json({ error: 'Kesalahan server internal.' }, { status: 500 });
  }
}
