import { NextRequest } from 'next/server';
import { notVoucherOrderWhere, subscriberWhere } from '@/lib/hotspot-customer';
import prisma from '@/lib/prisma';
import { requireAnyStaff } from '@/lib/auth';
import { invoiceTotal, PAYABLE_STATUSES } from '@/lib/payment/settle-invoice';

export async function GET(req: NextRequest) {
  const guard = await requireAnyStaff(req);
  if (!guard.ok) return guard.response;
  const user = guard.user;

  const [
    totalCustomers,
    activeCustomers,
    isolirCustomers,
    totalRouters,
    onlineRouters,
    invoicesThisMonth,
    paidInvoices,
    unpaidInvoices,
    recentLogs,
    customersByPackage,
    monthlyRevenue,
    activeOutages,
  ] = await Promise.all([
    prisma.customer.count({ where: { ...subscriberWhere, tenantId: user.tenantId } }),
    prisma.customer.count({ where: { ...subscriberWhere, tenantId: user.tenantId, status: 'active' } }),
    prisma.customer.count({ where: { ...subscriberWhere, tenantId: user.tenantId, status: 'isolir' } }),
    prisma.router.count({ where: { tenantId: user.tenantId } }),
    prisma.router.count({ where: { tenantId: user.tenantId, isOnline: true } }),
    prisma.invoice.count({ where: { ...notVoucherOrderWhere, tenantId: user.tenantId } }),
    prisma.invoice.count({ where: { ...notVoucherOrderWhere, tenantId: user.tenantId, status: 'lunas' } }),
    prisma.invoice.count({ where: { ...notVoucherOrderWhere, tenantId: user.tenantId, status: { in: ['terbit', 'jatuh_tempo'] } } }),
    prisma.activityLog.findMany({
      // Security audit entries (security.*) and the per-customer isolation
      // entries behind the daily report belong to the log page, not the feed.
      where: { tenantId: user.tenantId, NOT: [{ action: { startsWith: 'security.' } }, { action: 'customer_isolir' }] },
      include: { staff: { select: { name: true, role: true } } },
      orderBy: { createdAt: 'desc' },
      take: 10,
    }),
    prisma.customer.groupBy({
      by: ['packageId'],
      where: { ...subscriberWhere, tenantId: user.tenantId },
      _count: true,
    }),
    prisma.invoice.findMany({
      where: { tenantId: user.tenantId, status: 'lunas' },
      select: { period: true, paidAmount: true },
    }),
    prisma.ticket.findMany({
      where: {
        tenantId: user.tenantId,
        category: 'GANGGUAN',
        status: { in: ['OPEN', 'IN_PROGRESS', 'PENDING'] }
      },
      include: {
        customer: {
          select: { name: true, pppoeUser: true, phone: true }
        }
      },
      orderBy: { createdAt: 'desc' }
    })
  ]);

  // Calculate revenue
  const totalPaidAmount = paidInvoices ? await prisma.invoice.aggregate({
    where: { tenantId: user.tenantId, status: 'lunas' },
    _sum: { paidAmount: true },
  }) : { _sum: { paidAmount: 0 } };

  // What customers actually owe: tax and admin fee included, discounts deducted.
  const unpaid = await prisma.invoice.findMany({
    where: { ...notVoucherOrderWhere, tenantId: user.tenantId, status: { in: [...PAYABLE_STATUSES] } },
    select: { amount: true, totalAmount: true },
  });
  const tunggakan = unpaid.reduce((sum, inv) => sum + invoiceTotal(inv), 0);

  // Group revenue by month
  const revenueByMonth: Record<string, number> = {};
  monthlyRevenue.forEach((inv: { period: string | null; paidAmount: number | null }) => {
    if (inv.period && inv.paidAmount) {
      revenueByMonth[inv.period] = (revenueByMonth[inv.period] || 0) + inv.paidAmount;
    }
  });

  // Get package names for breakdown
  const packages = await prisma.package.findMany({
    where: { tenantId: user.tenantId },
    select: { id: true, name: true },
  });
  const packageMap = Object.fromEntries(packages.map((p: { id: string; name: string }) => [p.id, p.name]));

  return Response.json({
    kpi: {
      totalCustomers,
      activeCustomers,
      isolirCustomers,
      nonaktifCustomers: totalCustomers - activeCustomers - isolirCustomers,
      totalRouters,
      onlineRouters,
      offlineRouters: totalRouters - onlineRouters,
      totalInvoices: invoicesThisMonth,
      paidInvoices,
      unpaidInvoices,
      revenue: totalPaidAmount._sum.paidAmount || 0,
      tunggakan,
    },
    revenueByMonth,
    customersByPackage: customersByPackage.map((c: { packageId: string; _count: number }) => ({
      packageName: packageMap[c.packageId] || c.packageId,
      count: c._count,
    })),
    recentLogs: recentLogs.map((l) => ({
      id: l.id,
      action: l.action,
      detail: l.detail,
      staffName: l.staff?.name || 'System',
      staffRole: l.staff?.role || '',
      createdAt: l.createdAt,
    })),
    activeOutages: activeOutages.map((o) => ({
      id: o.id,
      customerId: o.customerId,
      customerName: o.customer?.name || 'Pelanggan',
      pppoeUser: o.customer?.pppoeUser || '',
      phone: o.customer?.phone || '',
      subject: o.subject,
      status: o.status,
      priority: o.priority,
      createdAt: o.createdAt
    }))
  });
}
