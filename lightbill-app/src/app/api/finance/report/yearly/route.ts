import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { requireStaff } from '@/lib/auth';
import { Action } from '@/lib/permissions';
import { zonedParts, startOfZonedDay, endOfZonedDay } from '@/lib/time';
import { serverError } from '@/lib/http';
import { invoiceTotal } from '@/lib/payment/settle-invoice';

export async function GET(request: Request) {
  try {
    const guard = await requireStaff(request, Action.VIEW_FINANCIALS);
    if (!guard.ok) return guard.response;
    const user = guard.user;

    const { searchParams } = new URL(request.url);
    const yearParam = searchParams.get('year'); // e.g. "2026"
    let year = zonedParts(new Date()).year;

    if (yearParam && /^\d{4}$/.test(yearParam)) {
      year = parseInt(yearParam);
    }

    interface MonthDataItem {
      monthName: string;
      income: number;
      expense: number;
      profit: number;
    }

    const monthsData: MonthDataItem[] = [];
    const monthNames = [
      'Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun',
      'Jul', 'Agt', 'Sep', 'Okt', 'Nov', 'Des'
    ];

    // Fetch all paid invoices for the entire year
    const startDate = startOfZonedDay({ year, month: 1, day: 1 });
    const endDate = endOfZonedDay({ year, month: 12, day: 31 });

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
        amount: true,
        paidAmount: true,
        totalAmount: true,
        paidDate: true,
      },
    });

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
        amount: true,
        createdAt: true,
      },
    });

    const expenses = await prisma.expense.findMany({
      where: {
        tenantId: user.tenantId,
        date: {
          gte: startDate,
          lte: endDate,
        },
      },
      select: {
        amount: true,
        date: true,
      },
    });

    // Helper to extract month index safely in Asia/Jakarta timezone (0-11)
    const getMonthIndex = (date: Date) => {
      try {
        const formatter = new Intl.DateTimeFormat('id-ID', { month: 'numeric', timeZone: 'Asia/Jakarta' });
        const formatted = formatter.format(date);
        return parseInt(formatted) - 1;
      } catch {
        return date.getMonth();
      }
    };

    // Initialize 12 months array
    for (let i = 0; i < 12; i++) {
      monthsData.push({
        monthName: monthNames[i],
        income: 0,
        expense: 0,
        profit: 0,
      });
    }

    // Populate invoices
    paidInvoices.forEach((inv) => {
      if (!inv.paidDate) return;
      const mIdx = getMonthIndex(inv.paidDate);
      if (mIdx >= 0 && mIdx < 12) {
        monthsData[mIdx].income += inv.paidAmount || invoiceTotal(inv);
      }
    });

    // Populate mitra purchases
    mitraPurchases.forEach((tx) => {
      const mIdx = getMonthIndex(tx.createdAt);
      if (mIdx >= 0 && mIdx < 12) {
        monthsData[mIdx].income += Math.abs(tx.amount);
      }
    });

    // Populate expenses
    expenses.forEach((exp) => {
      const mIdx = getMonthIndex(exp.date);
      if (mIdx >= 0 && mIdx < 12) {
        monthsData[mIdx].expense += exp.amount;
      }
    });

    // Calculate profit for each month
    monthsData.forEach((item) => {
      item.profit = item.income - item.expense;
    });

    // Calculate total summary
    const summary = monthsData.reduce((acc, curr) => {
      acc.total_income += curr.income;
      acc.total_expense += curr.expense;
      acc.total_profit += curr.profit;
      return acc;
    }, {
      total_income: 0,
      total_expense: 0,
      total_profit: 0
    });

    return NextResponse.json({
      success: true,
      year,
      summary,
      data: monthsData,
    });
  } catch (error) {
    console.error('Error fetching yearly report:', error);
    return serverError(error, 'api/finance/report/yearly', 'Gagal memuat laporan keuangan tahunan.');
  }
}
