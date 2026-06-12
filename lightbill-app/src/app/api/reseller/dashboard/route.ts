import { NextRequest, NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { getAuthUser } from '@/lib/auth';

export async function GET(request: Request) {
  try {
    const user = await getAuthUser(request as NextRequest);
    if (!user || user.role !== 'reseller') {
      return NextResponse.json(
        { success: false, error: 'Akses ditolak. Peran Anda bukan reseller.' },
        { status: 403 }
      );
    }

    const mitra = await prisma.mitra.findUnique({
      where: { staffId: user.id },
      include: {
        tenant: {
          select: {
            id: true,
            name: true,
            slug: true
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
        referralCode: {
          equals: mitra.slug || '',
          mode: 'insensitive'
        },
        status: 'approved'
      }
    });

    // Get list of referred customers for stats detail
    const referredCustomers = await prisma.customerRegistration.findMany({
      where: {
        tenantId: mitra.tenantId,
        referralCode: {
          equals: mitra.slug || '',
          mode: 'insensitive'
        },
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
      transactions
    });
  } catch (error: any) {
    console.error('[Reseller Dashboard API Error]', error);
    return NextResponse.json(
      { success: false, error: error.message || 'Gagal memuat data dashboard reseller.' },
      { status: 500 }
    );
  }
}
