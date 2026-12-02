import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { requireStaff } from '@/lib/auth';
import { Action } from '@/lib/permissions';
import { serverError } from '@/lib/http';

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
    const { action = 'create', id, category, amount, description, date } = body;

    if (action === 'create') {
      if (!category || !amount) {
        return NextResponse.json(
          { success: false, error: 'Kategori dan nominal pengeluaran harus diisi.' },
          { status: 400 }
        );
      }

      const expense = await prisma.expense.create({
        data: {
          tenantId: user.tenantId,
          category,
          amount: parseInt(amount),
          description: description || null,
          date: date ? new Date(date) : new Date(),
        },
      });

      await prisma.activityLog.create({
        data: {
          tenantId: user.tenantId,
          staffId: user.id,
          action: 'create_expense',
          detail: `Mencatat pengeluaran: Rp ${parseInt(amount).toLocaleString('id-ID')} untuk ${category}`,
        },
      });

      return NextResponse.json({
        success: true,
        message: 'Sukses mencatat pengeluaran operasional.',
        expense,
      });
    }

    if (action === 'update') {
      if (!id || !category || !amount) {
        return NextResponse.json(
          { success: false, error: 'ID, kategori, dan nominal pengeluaran harus diisi.' },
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
          amount: parseInt(amount),
          description: description || null,
          date: date ? new Date(date) : new Date(),
        },
      });

      await prisma.activityLog.create({
        data: {
          tenantId: user.tenantId,
          staffId: user.id,
          action: 'update_expense',
          detail: `Memperbarui pengeluaran: Rp ${parseInt(amount).toLocaleString('id-ID')} untuk ${category}`,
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
          detail: `Menghapus pengeluaran: Rp ${deleted.amount.toLocaleString('id-ID')} kategori ${deleted.category}`,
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
