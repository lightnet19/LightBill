import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { requireStaff } from '@/lib/auth';
import { Action } from '@/lib/permissions';

const MAX_DEPOSIT = 100_000_000;

export async function GET(request: Request) {
  try {
    const guard = await requireStaff(request, Action.MANAGE_MITRA);
    if (!guard.ok) return guard.response;
    const user = guard.user;
    const tenantId = user.tenantId;

    const mitras = await prisma.mitra.findMany({
      where: { tenantId },
      include: {
        transactions: {
          orderBy: { createdAt: 'desc' },
          take: 10,
        },
        _count: { select: { batches: true } },
      },
      orderBy: { name: 'asc' },
    });

    return NextResponse.json({
      success: true,
      mitras,
    });
  } catch (error: any) {
    console.error('Error fetching mitras:', error);
    return NextResponse.json(
      { success: false, error: error.message || 'Gagal memuat data mitra.' },
      { status: 500 }
    );
  }
}

export async function POST(request: Request) {
  try {
    const guard = await requireStaff(request, Action.MANAGE_MITRA);
    if (!guard.ok) return guard.response;
    const user = guard.user;
    const tenantId = user.tenantId;

    const body = await request.json();
    const {
      action = 'create', // create, deposit, edit
      id,
      name,
      phone,
      address,
      commissionRate = 0.10,
      area,
      amount = 0,
      description = '',
    } = body;

    if (action === 'create') {
      if (!name) {
        return NextResponse.json(
          { success: false, error: 'Nama mitra harus diisi.' },
          { status: 400 }
        );
      }

      let staffId: string | undefined = undefined;
      let { username, password } = body;

      // Auto-create or generate username and password if not provided
      if (!username) {
        username = `reseller_${(phone || name).replace(/[^a-zA-Z0-9]/g, '').toLowerCase()}`;
      }
      if (!password) {
        password = phone ? phone : 'reseller123';
      }

      // Check if username already exists for this tenant
      let existingStaff = await prisma.staff.findFirst({
        where: { tenantId, username }
      });
      if (existingStaff) {
        // Append a random number to resolve conflict
        username = `${username}_${Math.floor(100 + Math.random() * 900)}`;
      }

      const { hashSync } = require('bcryptjs');
      const passwordHash = hashSync(password, 10);
      const staff = await prisma.staff.create({
        data: {
          tenantId,
          name,
          username,
          passwordHash,
          role: 'reseller'
        }
      });
      staffId = staff.id;

      // Auto-generate a unique slug for referral
      let slug = body.slug || name.replace(/[^a-zA-Z0-9]/g, '-').toLowerCase();
      let existingMitraSlug = await prisma.mitra.findFirst({
        where: { slug }
      });
      if (existingMitraSlug) {
        slug = `${slug}-${Math.floor(100 + Math.random() * 900)}`;
      }

      const mitra = await prisma.mitra.create({
        data: {
          tenantId,
          name,
          phone,
          address,
          commissionRate: parseFloat(commissionRate) || 0.10,
          area,
          balance: 0,
          staffId,
          slug
        },
      });

      await prisma.activityLog.create({
        data: {
          tenantId,
          staffId: user.id,
          action: 'create_mitra',
          detail: `Menambahkan mitra baru: ${name} (Username: ${username || 'tanpa akun login'}, Area: ${area || '-'})`,
        },
      });

      return NextResponse.json({
        success: true,
        message: `Sukses menambahkan mitra baru "${name}".`,
        mitra,
      });
    }

    if (action === 'deposit') {
      const depAmount = Number(amount);
      if (!id || !Number.isInteger(depAmount) || depAmount <= 0 || depAmount > MAX_DEPOSIT) {
        return NextResponse.json(
          { success: false, error: 'Data deposit tidak valid.' },
          { status: 400 }
        );
      }

      const target = await prisma.mitra.findFirst({ where: { id, tenantId } });
      if (!target) {
        return NextResponse.json(
          { success: false, error: 'Mitra tidak ditemukan.' },
          { status: 404 }
        );
      }

      const mitra = await prisma.mitra.update({
        where: { id: target.id },
        data: {
          balance: { increment: depAmount },
        },
      });

      await prisma.mitraTransaction.create({
        data: {
          tenantId,
          mitraId: id,
          type: 'deposit',
          amount: depAmount,
          description: description || 'Top Up / Deposit Saldo',
        },
      });

      await prisma.activityLog.create({
        data: {
          tenantId,
          staffId: user.id,
          action: 'mitra_deposit',
          detail: `Top Up saldo mitra ${mitra.name}: Rp ${depAmount.toLocaleString('id-ID')}`,
        },
      });

      return NextResponse.json({
        success: true,
        message: `Sukses menambahkan saldo deposit Rp ${depAmount.toLocaleString('id-ID')} ke mitra "${mitra.name}".`,
        mitra,
      });
    }

    if (action === 'edit') {
      if (!id || !name) {
        return NextResponse.json(
          { success: false, error: 'ID dan nama mitra harus diisi.' },
          { status: 400 }
        );
      }

      const existingMitra = await prisma.mitra.findFirst({ where: { id, tenantId } });
      if (!existingMitra) {
        return NextResponse.json(
          { success: false, error: 'Mitra tidak ditemukan.' },
          { status: 404 }
        );
      }

      const mitra = await prisma.mitra.update({
        where: { id: existingMitra.id },
        data: {
          name,
          phone,
          address,
          commissionRate: parseFloat(commissionRate) || 0.10,
          area,
        },
      });

      await prisma.activityLog.create({
        data: {
          tenantId,
          staffId: user.id,
          action: 'edit_mitra',
          detail: `Mengubah data mitra: ${name}`,
        },
      });

      return NextResponse.json({
        success: true,
        message: `Sukses memperbarui data mitra "${name}".`,
        mitra,
      });
    }

    return NextResponse.json(
      { success: false, error: 'Action tidak dikenal.' },
      { status: 400 }
    );
  } catch (error: any) {
    console.error('Error processing mitra:', error);
    return NextResponse.json(
      { success: false, error: error.message || 'Gagal memproses transaksi mitra.' },
      { status: 500 }
    );
  }
}
