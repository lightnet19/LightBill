import { NextResponse } from 'next/server';
import { subscriberWhere } from '@/lib/hotspot-customer';
import { prisma } from '@/lib/prisma';
import { requireStaff } from '@/lib/auth';
import { Action } from '@/lib/permissions';
import { zonedParts, startOfZonedDay, endOfZonedDay } from "@/lib/time";
import { serverError } from '@/lib/http';
import { invoiceTotal } from '@/lib/payment/settle-invoice';

export async function GET(request: Request) {
  try {
    const guard = await requireStaff(request, Action.VIEW_FINANCIALS);
    if (!guard.ok) return guard.response;
    const user = guard.user;

    const { searchParams } = new URL(request.url);
    const dateParam = searchParams.get('date'); // format: YYYY-MM-DD
    
    // Selected day (YYYY-MM-DD) or today, as a calendar date in the ISP's
    // timezone; boundaries are that day's local midnight and end of day.
    let dayParts = zonedParts(new Date(), user.timezone);
    if (dateParam && /^\d{4}-\d{2}-\d{2}$/.test(dateParam)) {
      const [y, m, d] = dateParam.split('-').map(Number);
      dayParts = { year: y, month: m, day: d };
    }
    const startDate = startOfZonedDay(dayParts, user.timezone);
    const endDate = endOfZonedDay(dayParts, user.timezone);

    // 1. Fetch Invoices paid on this day
    const paidInvoices = await prisma.invoice.findMany({
      where: {
        tenantId: user.tenantId,
        status: 'lunas',
        paidDate: {
          gte: startDate,
          lte: endDate,
        },
      },
      select: {
        id: true,
        amount: true,
        paidAmount: true,
        totalAmount: true,
        paidDate: true,
        method: true,
        customer: {
          select: { name: true, pppoeUser: true },
        },
      },
    });

    // 2. Fetch reseller voucher purchases on this day
    const mitraPurchases = await prisma.mitraTransaction.findMany({
      where: {
        tenantId: user.tenantId,
        type: 'purchase',
        createdAt: {
          gte: startDate,
          lte: endDate,
        },
      },
      select: {
        id: true,
        amount: true,
        createdAt: true,
        description: true,
        mitra: {
          select: { name: true },
        },
      },
    });

    // 3. Fetch expenses on this day
    const expenses = await prisma.expense.findMany({
      where: {
        tenantId: user.tenantId,
        date: {
          gte: startDate,
          lte: endDate,
        },
      },
      select: {
        id: true,
        amount: true,
        category: true,
        description: true,
        date: true,
      },
    });

    // 4. New Customers count
    const newCustomersCount = await prisma.customer.count({
      where: {
        ...subscriberWhere,
        tenantId: user.tenantId,
        installDate: {
          gte: startDate,
          lte: endDate,
        },
      },
    });

    // 5. Isolir count
    const suspendedCustomersCount = await prisma.activityLog.count({
      where: {
        tenantId: user.tenantId,
        action: 'customer_isolir',
        createdAt: {
          gte: startDate,
          lte: endDate,
        },
      },
    });

    // Construct transaction list
    const transactions = [
      ...paidInvoices.map((inv) => ({
        id: inv.id,
        type: 'income',
        source: 'PPPoE Billing',
        name: inv.customer.name,
        detail: inv.customer.pppoeUser || '',
        amount: inv.paidAmount || invoiceTotal(inv),
        method: inv.method || 'Transfer',
        date: inv.paidDate || new Date(),
      })),
      ...mitraPurchases.map((tx) => ({
        id: tx.id,
        type: 'income',
        source: 'Hotspot Reseller',
        name: tx.mitra.name,
        detail: tx.description || 'Pembelian Voucher',
        amount: Math.abs(tx.amount),
        method: 'Saldo Reseller',
        date: tx.createdAt,
      })),
      ...expenses.map((exp) => ({
        id: exp.id,
        type: 'expense',
        source: 'Pengeluaran',
        name: exp.category,
        detail: exp.description || '',
        amount: exp.amount,
        method: 'Cash/Kas',
        date: exp.date,
      })),
    ].sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime());

    // Summarize
    const totalInvoiceIncome = paidInvoices.reduce((acc, curr) => acc + (curr.paidAmount || invoiceTotal(curr)), 0);
    const totalHotspotIncome = mitraPurchases.reduce((acc, curr) => acc + Math.abs(curr.amount), 0);
    const totalIncome = totalInvoiceIncome + totalHotspotIncome;
    const totalExpense = expenses.reduce((acc, curr) => acc + curr.amount, 0);
    const netProfit = totalIncome - totalExpense;

    return NextResponse.json({
      success: true,
      date: `${dayParts.year}-${String(dayParts.month).padStart(2, '0')}-${String(dayParts.day).padStart(2, '0')}`,
      summary: {
        totalInvoiceIncome,
        totalHotspotIncome,
        totalIncome,
        totalExpense,
        netProfit,
        newCustomersCount,
        suspendedCustomersCount,
        paidInvoicesCount: paidInvoices.length,
      },
      transactions,
    });
  } catch (error) {
    console.error('Error fetching daily report:', error);
    return serverError(error, 'api/finance/report/daily', 'Gagal memuat laporan harian.');
  }
}
