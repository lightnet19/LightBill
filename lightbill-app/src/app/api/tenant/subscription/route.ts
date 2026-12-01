import { NextRequest, NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { requireAnyStaff } from '@/lib/auth';

export async function GET(req: NextRequest) {
  const guard = await requireAnyStaff(req);
  if (!guard.ok) return guard.response;
  const user = guard.user;

  try {
    const customerCount = await prisma.customer.count({ where: { tenantId: user.tenantId } });
    const staffCount = await prisma.staff.count({ where: { tenantId: user.tenantId } });
    const routerCount = await prisma.router.count({ where: { tenantId: user.tenantId } });
    // Which gateway is active (a name, not a credential) so every staff role
    // can show the right payment options.
    const tenant = await prisma.tenant.findUnique({ where: { id: user.tenantId }, select: { paymentGateway: true, name: true, address: true, phone: true } });

    return NextResponse.json({
      success: true,
      paymentGateway: tenant?.paymentGateway ?? 'none',
      // Letterhead for printed receipts.
      tenant: { name: tenant?.name ?? '', address: tenant?.address ?? null, phone: tenant?.phone ?? null },
      subscription: {
        plan: 'unlimited',
        status: 'active',
        maxCustomers: 999999,
        maxStaff: 99999,
        maxRouters: 99999,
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
