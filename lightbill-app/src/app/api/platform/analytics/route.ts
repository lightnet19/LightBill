import { NextRequest, NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { getAuthPlatformAdmin, unauthorizedPlatform } from '@/lib/auth-platform';

export async function GET(req: NextRequest) {
  const admin = await getAuthPlatformAdmin(req);
  if (!admin) return unauthorizedPlatform();

  try {
    const totalTenants = await prisma.tenant.count();
    const activeTenants = await prisma.tenant.count({
      where: { isActive: true }
    });

    const activeSubscriptions = await prisma.subscription.count({
      where: { status: 'active' }
    });

    const activeTrials = await prisma.subscription.count({
      where: { status: 'trial' }
    });

    const totalStaff = await prisma.staff.count();
    const totalCustomers = await prisma.customer.count();
    const totalRouters = await prisma.router.count();

    // Calculate MRR (Monthly Recurring Revenue) from active subscriptions
    const activeSubsData = await prisma.subscription.findMany({
      where: { status: 'active' },
      select: { monthlyPrice: true }
    });
    const mrr = activeSubsData.reduce((sum, sub) => sum + sub.monthlyPrice, 0);

    // Get 5 recent tenants
    const recentTenants = await prisma.tenant.findMany({
      take: 5,
      orderBy: { createdAt: 'desc' },
      include: {
        subscription: true
      }
    });

    // Get 5 recent payments
    const recentPayments = await prisma.subscriptionPayment.findMany({
      take: 5,
      orderBy: { createdAt: 'desc' },
      include: {
        subscription: {
          include: {
            tenant: {
              select: { name: true, slug: true }
            }
          }
        }
      }
    });

    return NextResponse.json({
      success: true,
      stats: {
        totalTenants,
        activeTenants,
        activeSubscriptions,
        activeTrials,
        totalStaff,
        totalCustomers,
        totalRouters,
        mrr
      },
      recentTenants: recentTenants.map(t => ({
        id: t.id,
        name: t.name,
        slug: t.slug,
        createdAt: t.createdAt,
        isActive: t.isActive,
        plan: t.subscription?.plan || 'trial',
        status: t.subscription?.status || 'active'
      })),
      recentPayments: recentPayments.map(p => ({
        id: p.id,
        amount: p.amount,
        status: p.status,
        method: p.method,
        period: p.period,
        createdAt: p.createdAt,
        tenantName: p.subscription.tenant.name,
        tenantSlug: p.subscription.tenant.slug
      }))
    });
  } catch (error: any) {
    console.error('[Platform Analytics API Error]', error);
    return NextResponse.json({ error: 'Terjadi kesalahan sistem.' }, { status: 500 });
  }
}
