import { localeOf } from '@/lib/tenant-zone';
import { NextRequest } from 'next/server';
import prisma from '@/lib/prisma';
import { computeInvoicePriority } from '@/lib/invoice-priority';
import { limitByIp, isRateLimited, recordFailure } from '@/lib/rate-limit';
import { phoneNumbers } from '@/lib/phone-format';
import { maskName } from '@/lib/mask';

const NO_MATCH = 'Data pelanggan tidak cocok. Periksa ID/username dan 4 digit terakhir nomor HP.';
const FAILURE_WINDOW_MS = 15 * 60 * 1000;


export async function GET(
  req: NextRequest,
  { params }: { params: Promise<{ tenantSlug: string }> }
) {
  const { tenantSlug } = await params;
  
  const limited = await limitByIp(req, 'public_invoices', 30, 60000);
  if (limited) return limited;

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

    // Second factor: the last 4 digits of the registered phone number, or an
    // invoice ID of this customer (the payment success page holds those; they
    // are unguessable and only given to the payer). Failed attempts are
    // limited per identifier so the 4 digits cannot be brute-forced.
    const failureKey = `public-invoices:${tenant.id}:${customerId.toLowerCase()}`;
    if (await isRateLimited(failureKey, 5)) {
      return Response.json({ error: 'Terlalu banyak percobaan. Coba lagi dalam 15 menit.' }, { status: 429 });
    }
    const phone4 = (req.nextUrl.searchParams.get('phone4') || '').replace(/\D/g, '');
    const invoiceIds = (req.nextUrl.searchParams.get('invoiceIds') || '').split(',').map(s => s.trim()).filter(Boolean).slice(0, 20);
    let verified = false;
    if (customer) {
      if (phone4.length === 4 && phoneNumbers(customer.phone, tenant.country).some((p) => p.endsWith(phone4))) {
        verified = true;
      } else if (invoiceIds.length > 0) {
        verified = (await prisma.invoice.count({ where: { id: { in: invoiceIds }, customerId: customer.id } })) > 0;
      }
    }
    if (!customer || !verified) {
      await recordFailure(failureKey, FAILURE_WINDOW_MS);
      return Response.json({ error: NO_MATCH }, { status: 404 });
    }

    // Fetch all invoices for priority calculation
    const invoices = await prisma.invoice.findMany({
      where: {
        customerId: customer.id,
        tenantId: tenant.id,
        // Not bills the customer has to deal with (they showed as "locked").
        status: { notIn: ['draft', 'batal'] }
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
        name: maskName(customer.name),
        status: customer.status,
        suspendType: customer.suspendType,
        packageName: customer.package?.name || '-',
        packagePrice: customer.package?.price || 0,
        packageSpeed: customer.package?.speed || '-'
      },
      // Whitelist fields: never expose internal references (externalId,
      // paymentToken, notes) or tenant/customer foreign keys publicly.
      invoices: computedInvoices.map((inv) => ({
        id: inv.id,
        period: inv.period,
        amount: inv.amount,
        baseAmount: inv.baseAmount,
        taxRate: inv.taxRate,
        taxAmount: inv.taxAmount,
        taxType: inv.taxType,
        adminFee: inv.adminFee,
        discountAmount: inv.discountAmount,
        totalAmount: inv.totalAmount,
        prorataFactor: inv.prorataFactor,
        prorataNote: inv.prorataNote,
        status: inv.status,
        dueDate: inv.dueDate,
        paidDate: inv.paidDate,
        isPayable: inv.isPayable,
        isSkipped: inv.isSkipped,
        lockedReason: inv.lockedReason,
      })),
      tenant: {
        name: tenant.name,
        ...localeOf(tenant),
        slug: tenant.slug,
        logo: tenant.logo,
        phone: tenant.phone,
        address: tenant.address,
        paymentGateway: tenant.paymentGateway,
        manualTransferInfo: tenant.manualTransferInfo,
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
  } catch (err) {
    console.error('[Public Invoices GET Error]', err);
    return Response.json({ error: 'Terjadi kesalahan sistem internal.' }, { status: 500 });
  }
}
