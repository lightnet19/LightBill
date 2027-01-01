import { NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { requireReseller } from '@/lib/auth';
import { slugVariants } from '@/lib/referral-service';
import { serverError } from '@/lib/http';

export async function GET(request: Request) {
  try {
    const guard = await requireReseller(request);
    if (!guard.ok) return guard.response;
    const user = guard.user;

    const mitra = await prisma.mitra.findUnique({
      where: { staffId: user.id },
      include: {
        tenant: {
          select: {
            id: true,
            name: true,
            slug: true,
            timezone: true,
            country: true,
            currency: true,
            language: true,
            commissionBasis: true
          }
        }
      }
    });

    if (!mitra) {
      return NextResponse.json(
        { success: false, error: 'Data Mitra tidak ditemukan untuk staf ini.' },
        { status: 404 }
      );
    }

    // Get last 15 transactions
    const transactions = await prisma.mitraTransaction.findMany({
      where: { mitraId: mitra.id },
      orderBy: { createdAt: 'desc' },
      take: 15
    });

    // All commissions: the 15 newest transactions are mostly purchases
    const commissions = await prisma.mitraTransaction.findMany({
      where: { mitraId: mitra.id, type: 'commission' },
      orderBy: { createdAt: 'desc' },
    });

    // Get voucher statistics
    const activeVouchersCount = await prisma.voucher.count({
      where: {
        batch: {
          mitraId: mitra.id
        },
        status: 'active'
      }
    });

    const usedVouchersCount = await prisma.voucher.count({
      where: {
        batch: {
          mitraId: mitra.id
        },
        status: 'used'
      }
    });

    // Get referral count
    const referralCount = await prisma.customerRegistration.count({
      where: {
        tenantId: mitra.tenantId,
        referralCode: { in: mitra.slug ? slugVariants(mitra.slug) : [] },
        status: 'approved'
      }
    });

    // Get list of referred customers for stats detail
    const referredCustomers = await prisma.customerRegistration.findMany({
      where: {
        tenantId: mitra.tenantId,
        referralCode: { in: mitra.slug ? slugVariants(mitra.slug) : [] },
        status: 'approved'
      },
      select: {
        id: true,
        nameKtp: true,
        phone: true,
        address: true,
        status: true,
        reviewedAt: true,
        package: {
          select: {
            name: true,
            price: true
          }
        }
      },
      orderBy: { reviewedAt: 'desc' }
    });

    return NextResponse.json({
      success: true,
      mitra: {
        id: mitra.id,
        name: mitra.name,
        phone: mitra.phone,
        address: mitra.address,
        balance: mitra.balance,
        commissionRate: mitra.commissionRate,
        area: mitra.area,
        slug: mitra.slug,
        tenant: mitra.tenant
      },
      stats: {
        activeVouchers: activeVouchersCount,
        usedVouchers: usedVouchersCount,
        referralCount,
        referredCustomers
      },
      transactions,
      commissions
    });
  } catch (error) {
    console.error('[Reseller Dashboard API Error]', error);
    return serverError(error, 'api/reseller/dashboard', 'Gagal memuat data dashboard reseller.');
  }
}
