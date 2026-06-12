import { NextRequest } from 'next/server';
import prisma from '@/lib/prisma';
import { computeInvoicePriority } from '@/lib/invoice-priority';
import { checkRateLimit, getRateLimitKey } from '@/lib/rate-limit';

export async function GET(
  req: NextRequest,
  { params }: { params: Promise<{ tenantSlug: string }> }
) {
  const { tenantSlug } = await params;
  
  const rateLimitKey = getRateLimitKey(req, 'public_invoices');
  const rateLimitResult = checkRateLimit(rateLimitKey, 30, 60000); // 30 requests per minute
  if (!rateLimitResult.success) {
    return Response.json(
      { error: 'Batas request terlampaui. Silakan coba beberapa saat lagi.' },
      { 
        status: 429,
        headers: {
          'Retry-After': Math.ceil((rateLimitResult.reset - Date.now()) / 1000).toString()
        }
      }
    );
  }

  try {
    const tenant = await prisma.tenant.findUnique({
      where: { slug: tenantSlug }
    });

    if (!tenant) {
      return Response.json({ error: 'ISP (Tenant) tidak ditemukan.' }, { status: 404 });
    }

    const customerId = req.nextUrl.searchParams.get('customerId');
    if (!customerId) {
      return Response.json({ error: 'ID Pelanggan atau Username PPPoE wajib diisi.' }, { status: 400 });
    }

    // Find customer by ID or PPPoE User within this tenant
    const customer = await prisma.customer.findFirst({
      where: {
        tenantId: tenant.id,
        OR: [
          { id: customerId },
          { pppoeUser: customerId }
        ]
      },
      include: {
        package: {
          select: {
            name: true,
            price: true,
            speed: true
          }
        }
      }
    });

    if (!customer) {
      return Response.json({ error: 'Pelanggan tidak ditemukan.' }, { status: 404 });
    }

    // Fetch all invoices for priority calculation
    const invoices = await prisma.invoice.findMany({
      where: {
        customerId: customer.id,
        tenantId: tenant.id
      },
      orderBy: {
        period: 'asc'
      }
    });

    const computedInvoices = computeInvoicePriority(invoices);

    return Response.json({
      success: true,
      customer: {
        id: customer.id,
        name: customer.name,
        status: customer.status,
        suspendType: customer.suspendType,
        packageName: customer.package?.name || '-',
        packagePrice: customer.package?.price || 0,
        packageSpeed: customer.package?.speed || '-'
      },
      invoices: computedInvoices,
      tenant: {
        name: tenant.name,
        slug: tenant.slug,
        logo: tenant.logo,
        phone: tenant.phone,
        address: tenant.address,
        paymentGateway: tenant.paymentGateway,
        midtransClientKey: tenant.midtransClientKey,
        midtransIsProduction: tenant.midtransIsProduction,
        enablePPN: tenant.enablePPN,
        ppnRate: tenant.ppnRate,
        ppnType: tenant.ppnType,
        enableAdminFee: tenant.enableAdminFee,
        adminFeeType: tenant.adminFeeType,
        adminFeeValue: tenant.adminFeeValue
      }
    });
  } catch (err: any) {
    console.error('[Public Invoices GET Error]', err);
    return Response.json({ error: 'Terjadi kesalahan sistem internal.' }, { status: 500 });
  }
}
