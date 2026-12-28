import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { requireStaff } from '@/lib/auth';
import { Action } from '@/lib/permissions';
import { zonedParts, startOfZonedDay, endOfZonedDay, daysInMonth as monthLength } from '@/lib/time';
import { serverError } from '@/lib/http';
import { invoiceTotal } from '@/lib/payment/settle-invoice';

export async function GET(request: Request) {
  try {
    const guard = await requireStaff(request, Action.VIEW_FINANCIALS);
    if (!guard.ok) return guard.response;
    const user = guard.user;

    const { searchParams } = new URL(request.url);
    const monthParam = searchParams.get('month'); // format: YYYY-MM
    const nowParts = zonedParts(new Date());
    let year = nowParts.year;
    let month = nowParts.month;

    if (monthParam && /^\d{4}-\d{2}$/.test(monthParam)) {
      const parts = monthParam.split('-');
      year = parseInt(parts[0]);
      month = parseInt(parts[1]);
    }

    // Set local dates in Asia/Jakarta timezone equivalent (UTC+7)
    // Start date of month (00:00:00 WIB = YYYY-MM-01T00:00:00+07:00 => YYYY-MM-01T17:00:00-1day UTC)
    // To make query timezone-safe, let's create Date objects in local time
    const daysInMonth = monthLength(year, month);
    const startDate = startOfZonedDay({ year, month, day: 1 });
    const endDate = endOfZonedDay({ year, month, day: daysInMonth });

    // 1. Fetch successful invoices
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
        method: true,
      },
    });

    // 2. Fetch Mitra purchase transactions (reseller voucher sales)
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

    // 3. Fetch Expenses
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

    // Initialize days structure
    const daysData = Array.from({ length: daysInMonth }, (_, i) => {
      const dayNum = i + 1;
      const dayStr = String(dayNum).padStart(2, '0');
      const dateStr = `${year}-${String(month).padStart(2, '0')}-${dayStr}`;
      return {
        day: dayNum,
        date: dateStr,
        income_cash: 0,
        income_transfer: 0,
        expense: 0,
        net: 0,
      };
    });

    // Helper to extract day index safely in Asia/Jakarta timezone
    const getDayIndex = (date: Date) => {
      try {
        const formatter = new Intl.DateTimeFormat('id-ID', { day: 'numeric', timeZone: 'Asia/Jakarta' });
        const formatted = formatter.format(date);
        return parseInt(formatted) - 1;
      } catch {
        return date.getDate() - 1;
      }
    };

    // Populate invoices
    paidInvoices.forEach((inv) => {
      if (!inv.paidDate) return;
      const idx = getDayIndex(inv.paidDate);
      if (idx >= 0 && idx < daysInMonth) {
        const amt = inv.paidAmount || invoiceTotal(inv);
        const isCash = inv.method?.toLowerCase() === 'tunai';
        if (isCash) {
          daysData[idx].income_cash += amt;
        } else {
          daysData[idx].income_transfer += amt;
        }
      }
    });

    // Populate mitra transactions (all digital / balance-based = transfer category)
    mitraPurchases.forEach((tx) => {
      const idx = getDayIndex(tx.createdAt);
      if (idx >= 0 && idx < daysInMonth) {
        const amt = Math.abs(tx.amount);
        daysData[idx].income_transfer += amt;
      }
    });

    // Populate expenses
    expenses.forEach((exp) => {
      const idx = getDayIndex(exp.date);
      if (idx >= 0 && idx < daysInMonth) {
        daysData[idx].expense += exp.amount;
      }
    });

    // Calculate net for each day
    daysData.forEach((day) => {
      day.net = (day.income_cash + day.income_transfer) - day.expense;
    });

    // Calculate total summary
    const summary = daysData.reduce((acc, day) => {
        acc.total_income_cash += day.income_cash;
        acc.total_income_transfer += day.income_transfer;
        acc.total_expense += day.expense;
        acc.total_net += day.net;
        return acc;
      },
      {
        total_income_cash: 0,
        total_income_transfer: 0,
        total_expense: 0,
        total_net: 0,
      }
    );

    return NextResponse.json({
      success: true,
      month: String(month).padStart(2, '0'),
      year: String(year),
      summary,
      data: daysData,
    });
  } catch (error) {
    console.error('Error fetching monthly report:', error);
    return serverError(error, 'api/finance/report/monthly', 'Gagal memuat laporan matrix bulanan.');
  }
}
