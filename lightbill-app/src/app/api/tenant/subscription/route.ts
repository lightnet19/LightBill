import { NextRequest, NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { getAuthUser, unauthorized } from '@/lib/auth';
import { getTenantSubscription } from '@/lib/subscription-guard';

export async function GET(req: NextRequest) {
  const user = await getAuthUser(req);
  if (!user) return unauthorized();

  try {
    const sub = await getTenantSubscription(user.tenantId);

    // Calculate current resource counts
    const customerCount = await prisma.customer.count({ where: { tenantId: user.tenantId } });
    const staffCount = await prisma.staff.count({ where: { tenantId: user.tenantId } });
    const routerCount = await prisma.router.count({ where: { tenantId: user.tenantId } });

    return NextResponse.json({
      success: true,
      subscription: sub ? {
        id: sub.id,
        plan: sub.plan,
        status: sub.status,
        maxCustomers: sub.maxCustomers,
        maxStaff: sub.maxStaff,
        maxRouters: sub.maxRouters,
        trialEndsAt: sub.trialEndsAt,
        currentPeriodEnd: sub.currentPeriodEnd,
        monthlyPrice: sub.monthlyPrice
      } : {
        plan: 'trial',
        status: 'active',
        maxCustomers: 50,
        maxStaff: 3,
        maxRouters: 2,
        trialEndsAt: null,
        currentPeriodEnd: null,
        monthlyPrice: 0
      },
      counts: {
        customers: customerCount,
        staff: staffCount,
        routers: routerCount
      }
    });

  } catch (error: any) {
    console.error('[Tenant Subscription GET Error]', error);
    return NextResponse.json({ success: false, error: 'Gagal mengambil status langganan.' }, { status: 500 });
  }
}
