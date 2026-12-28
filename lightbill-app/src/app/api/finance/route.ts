import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { requireStaff } from '@/lib/auth';
import { Action } from '@/lib/permissions';
import { serverError } from '@/lib/http';
import { invoiceTotal } from '@/lib/payment/settle-invoice';
import { appTimezone } from '@/lib/time';

export async function GET(request: Request) {
  try {
    const guard = await requireStaff(request, Action.VIEW_FINANCIALS);
    if (!guard.ok) return guard.response;
    const user = guard.user;

    // 1. Fetch all successful invoices (Lunas)
    const paidInvoices = await prisma.invoice.findMany({
      where: {
        tenantId: user.tenantId,
        status: 'lunas',
      },
      select: {
        amount: true,
        paidAmount: true,
        totalAmount: true,
        paidDate: true,
        customer: { select: { name: true } },
      },
    });

    // 2. Fetch all Mitra purchase transactions
    const mitraPurchases = await prisma.mitraTransaction.findMany({
      where: {
        tenantId: user.tenantId,
        type: 'purchase',
      },
      select: {
        amount: true,
        createdAt: true,
        mitra: { select: { name: true } },
      },
    });

    // 3. Fetch all expenses
    const expenses = await prisma.expense.findMany({
      where: {
        tenantId: user.tenantId,
      },
      select: {
        id: true,
        amount: true,
        category: true,
        description: true,
        date: true,
      },
    });

    // Calculations
    const invoiceIncome = paidInvoices.reduce((acc: number, curr) => acc + (curr.paidAmount || invoiceTotal(curr)), 0);
    // Note: Mitra transactions purchases amounts are stored as negative (e.g. -45000), let's absolute it
    const hotspotIncome = mitraPurchases.reduce((acc: number, curr) => acc + Math.abs(curr.amount), 0);
    const totalIncome = invoiceIncome + hotspotIncome;

    const totalExpense = expenses.reduce((acc: number, curr) => acc + curr.amount, 0);
    const netProfit = totalIncome - totalExpense;

    // Monthly breakdown (last 6 months)
    const monthlyData: Record<string, { income: number; expense: number; profit: number }> = {};

    // Group invoices
    paidInvoices.forEach((inv) => {
      const date = inv.paidDate || inv.paidDate || new Date();
      const monthKey = new Date(date).toLocaleString('id-ID', { month: 'short', year: 'numeric', timeZone: appTimezone() });
      if (!monthlyData[monthKey]) {
        monthlyData[monthKey] = { income: 0, expense: 0, profit: 0 };
      }
      monthlyData[monthKey].income += (inv.paidAmount || invoiceTotal(inv));
    });

    // Group hotspot purchases
    mitraPurchases.forEach((tx) => {
      const monthKey = new Date(tx.createdAt).toLocaleString('id-ID', { month: 'short', year: 'numeric', timeZone: appTimezone() });
      if (!monthlyData[monthKey]) {
        monthlyData[monthKey] = { income: 0, expense: 0, profit: 0 };
      }
      monthlyData[monthKey].income += Math.abs(tx.amount);
    });

    // Group expenses
    expenses.forEach((exp) => {
      const monthKey = new Date(exp.date).toLocaleString('id-ID', { month: 'short', year: 'numeric', timeZone: appTimezone() });
      if (!monthlyData[monthKey]) {
        monthlyData[monthKey] = { income: 0, expense: 0, profit: 0 };
      }
      monthlyData[monthKey].expense += exp.amount;
    });

    // Calculate monthly profits
    const chartData = Object.entries(monthlyData).map(([name, data]) => ({
      name,
      income: data.income,
      expense: data.expense,
      profit: data.income - data.expense,
    })).sort((a, b) => {
      // Very simple sorting helper by date parsing
      return new Date(a.name).getTime() - new Date(b.name).getTime();
    });

    // Expenses by Category
    const categoryData: Record<string, number> = {};
    expenses.forEach((exp) => {
      categoryData[exp.category] = (categoryData[exp.category] || 0) + exp.amount;
    });

    const categoryBreakdown = Object.entries(categoryData).map(([name, value]) => ({
      name,
      value,
    }));

    return NextResponse.json({
      success: true,
      summary: {
        invoiceIncome,
        hotspotIncome,
        totalIncome,
        totalExpense,
        netProfit,
      },
      chartData,
      categoryBreakdown,
      rawIncomes: [
        ...paidInvoices.map((inv) => ({
          source: 'PPPoE Billing',
          name: inv.customer.name,
          amount: inv.paidAmount || invoiceTotal(inv),
          date: inv.paidDate || new Date(),
        })),
        ...mitraPurchases.map((tx) => ({
          source: 'Hotspot Reseller',
          name: tx.mitra.name,
          amount: Math.abs(tx.amount),
          date: tx.createdAt,
        })),
      ].sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime()),
      rawExpenses: expenses.map((exp) => ({
        id: exp.id,
        category: exp.category,
        description: exp.description,
        amount: exp.amount,
        date: exp.date,
      })).sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime()),
    });
  } catch (error) {
    console.error('Error fetching financial reports:', error);
    return serverError(error, 'api/finance', 'Gagal memuat laporan keuangan.');
  }
}
