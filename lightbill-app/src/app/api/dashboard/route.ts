import { NextRequest } from 'next/server';
import { notVoucherOrderWhere, subscriberWhere } from '@/lib/hotspot-customer';
import prisma from '@/lib/prisma';
import { requireAnyStaff } from '@/lib/auth';
import { Action, can } from '@/lib/permissions';
import { addMonths, startOfZonedDay, zonedParts } from '@/lib/time';
import { invoiceTotal, PAYABLE_STATUSES } from '@/lib/payment/settle-invoice';

export async function GET(req: NextRequest) {
  const guard = await requireAnyStaff(req);
  if (!guard.ok) return guard.response;
  const user = guard.user;
  // Money only for those who may open the finance reports.
  const showMoney = can(user, Action.VIEW_FINANCIALS);
  // The activity feed is the log, amounts and all: only for who may read the log.
  const showLog = can(user, Action.VIEW_LOGS);
  const now = zonedParts(new Date(), user.timezone);
  const thisMonth = { gte: startOfZonedDay({ ...now, day: 1 }, user.timezone), lt: startOfZonedDay({ ...addMonths(now, 1), day: 1 }, user.timezone) };

  const [
    totalCustomers,
    activeCustomers,
    isolirCustomers,
    totalRouters,
    onlineRouters,
    totalInvoices,
    paidThisMonth,
    partnerPurchases,
    unpaidInvoices,
    recentLogs,
    customersByPackage,
    activeOutages,
  ] = await Promise.all([
    prisma.customer.count({ where: { ...subscriberWhere, tenantId: user.tenantId } }),
    prisma.customer.count({ where: { ...subscriberWhere, tenantId: user.tenantId, status: 'active' } }),
    prisma.customer.count({ where: { ...subscriberWhere, tenantId: user.tenantId, status: 'isolir' } }),
    prisma.router.count({ where: { tenantId: user.tenantId } }),
    prisma.router.count({ where: { tenantId: user.tenantId, isOnline: true } }),
    prisma.invoice.count({ where: { ...notVoucherOrderWhere, tenantId: user.tenantId } }),
    prisma.invoice.findMany({
      where: { tenantId: user.tenantId, status: 'lunas', paidDate: thisMonth },
      select: { amount: true, totalAmount: true, paidAmount: true },
    }),
    prisma.mitraTransaction.findMany({ where: { tenantId: user.tenantId, type: 'purchase', createdAt: thisMonth }, select: { amount: true } }),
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

  // The same income as this month's finance report: bills by payment date, and voucher batches bought by partners.
  const revenue = paidThisMonth.reduce((sum, inv) => sum + (inv.paidAmount || invoiceTotal(inv)), 0)
    + partnerPurchases.reduce((sum, tx) => sum + Math.abs(tx.amount), 0);

  // What customers actually owe: tax and admin fee included, discounts deducted.
  const unpaid = await prisma.invoice.findMany({
    where: { ...notVoucherOrderWhere, tenantId: user.tenantId, status: { in: [...PAYABLE_STATUSES] } },
    select: { amount: true, totalAmount: true },
  });
  const tunggakan = unpaid.reduce((sum, inv) => sum + invoiceTotal(inv), 0);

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
      totalInvoices,
      paidInvoices: paidThisMonth.length,
      unpaidInvoices,
      revenue: showMoney ? revenue : null,
      tunggakan: showMoney ? tunggakan : null,
    },
    customersByPackage: customersByPackage.map((c: { packageId: string; _count: number }) => ({
      packageName: packageMap[c.packageId] || c.packageId,
      count: c._count,
    })),
    recentLogs: !showLog ? null : recentLogs.map((l) => ({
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
