import { formatMoney } from '@/lib/money';
import { parseDay } from '@/lib/time';
import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { requireStaff } from '@/lib/auth';
import { Action } from '@/lib/permissions';
import { serverError } from '@/lib/http';

const MAX_AMOUNT = 2_000_000_000; // the column is a 32-bit integer

export async function GET(request: Request) {
  try {
    const guard = await requireStaff(request, Action.VIEW_FINANCIALS);
    if (!guard.ok) return guard.response;
    const user = guard.user;

    const { searchParams } = new URL(request.url);
    const category = searchParams.get('category') || undefined;

    const expenses = await prisma.expense.findMany({
      where: {
        tenantId: user.tenantId,
        category: category ? category : undefined,
      },
      orderBy: { date: 'desc' },
    });

    return NextResponse.json({
      success: true,
      expenses,
    });
  } catch (error) {
    console.error('Error fetching expenses:', error);
    return serverError(error, 'api/expenses', 'Gagal memuat daftar pengeluaran.');
  }
}

export async function POST(request: Request) {
  try {
    const guard = await requireStaff(request, Action.MANAGE_EXPENSES);
    if (!guard.ok) return guard.response;
    const user = guard.user;

    const body = await request.json();
    const { action = 'create', id, category, description, date } = body;
    const amount = Number(body.amount);
    const parsedDate = date ? parseDay(date, user.timezone) ?? new Date(NaN) : null;
    if (action === 'create' || action === 'update') {
      if (!category || typeof category !== 'string' || !Number.isInteger(amount) || amount <= 0 || amount > MAX_AMOUNT) {
        return NextResponse.json({ success: false, error: 'Isi kategori dan nominal pengeluaran (bilangan bulat lebih dari 0).' }, { status: 400 });
      }
      if (parsedDate && Number.isNaN(parsedDate.getTime())) {
        return NextResponse.json({ success: false, error: 'Tanggal pengeluaran tidak valid.' }, { status: 400 });
      }
    }

    if (action === 'create') {
      const expense = await prisma.expense.create({
        data: {
          tenantId: user.tenantId,
          category,
          amount,
          description: description || null,
          date: parsedDate ?? new Date(),
        },
      });

      await prisma.activityLog.create({
        data: {
          tenantId: user.tenantId,
          staffId: user.id,
          action: 'create_expense',
          detail: `Mencatat pengeluaran: ${formatMoney(amount, user.currency)} untuk ${category}`,
        },
      });

      return NextResponse.json({
        success: true,
        message: 'Sukses mencatat pengeluaran operasional.',
        expense,
      });
    }

    if (action === 'update') {
      if (!id) {
        return NextResponse.json(
          { success: false, error: 'ID pengeluaran harus diisi.' },
          { status: 400 }
        );
      }

      // Only this ISP's own records (an id from another ISP used to work).
      if (!(await prisma.expense.findFirst({ where: { id, tenantId: user.tenantId }, select: { id: true } }))) {
        return NextResponse.json({ success: false, error: 'Pengeluaran tidak ditemukan.' }, { status: 404 });
      }
      const updated = await prisma.expense.update({
        where: { id, tenantId: user.tenantId },
        data: {
          category,
          amount,
          description: description || null,
          ...(parsedDate ? { date: parsedDate } : {}),
        },
      });

      await prisma.activityLog.create({
        data: {
          tenantId: user.tenantId,
          staffId: user.id,
          action: 'update_expense',
          detail: `Memperbarui pengeluaran: ${formatMoney(amount, user.currency)} untuk ${category}`,
        },
      });

      return NextResponse.json({
        success: true,
        message: 'Sukses memperbarui data pengeluaran.',
        expense: updated,
      });
    }

    if (action === 'delete') {
      if (!id) {
        return NextResponse.json(
          { success: false, error: 'ID pengeluaran harus diisi.' },
          { status: 400 }
        );
      }

      // Only this ISP's own records (an id from another ISP used to work).
      if (!(await prisma.expense.findFirst({ where: { id, tenantId: user.tenantId }, select: { id: true } }))) {
        return NextResponse.json({ success: false, error: 'Pengeluaran tidak ditemukan.' }, { status: 404 });
      }
      const deleted = await prisma.expense.delete({
        where: { id, tenantId: user.tenantId },
      });

      await prisma.activityLog.create({
        data: {
          tenantId: user.tenantId,
          staffId: user.id,
          action: 'delete_expense',
          detail: `Menghapus pengeluaran: ${formatMoney(deleted.amount, user.currency)} kategori ${deleted.category}`,
        },
      });

      return NextResponse.json({
        success: true,
        message: 'Sukses menghapus data pengeluaran.',
      });
    }

    return NextResponse.json(
      { success: false, error: 'Action tidak dikenal.' },
      { status: 400 }
    );
  } catch (error) {
    console.error('Error modifying expenses:', error);
    return serverError(error, 'api/expenses', 'Gagal memproses data pengeluaran.');
  }
}
