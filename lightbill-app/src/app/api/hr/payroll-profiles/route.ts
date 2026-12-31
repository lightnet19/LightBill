import { NextRequest, NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { requireStaff } from '@/lib/auth';
import { Action } from '@/lib/permissions';
import { serverError } from '@/lib/http';

export async function GET(req: NextRequest) {
  const guard = await requireStaff(req, Action.MANAGE_PAYROLL);
  if (!guard.ok) return guard.response;
  const user = guard.user;


  const staffList = await prisma.staff.findMany({
    where: { tenantId: user.tenantId, isActive: true },
    select: {
      id: true,
      name: true,
      username: true,
      role: true,
      avatar: true,
      payrollProfile: true,
    },
  });

  return NextResponse.json(staffList);
}

export async function POST(req: NextRequest) {
  const guard = await requireStaff(req, Action.MANAGE_PAYROLL);
  if (!guard.ok) return guard.response;
  const user = guard.user;


  try {
    const body = await req.json();
    const { staffId } = body;

    if (!staffId) {
      return NextResponse.json({ error: 'ID karyawan harus diisi.' }, { status: 400 });
    }

    const amounts = { baseSalary: 0, dailyAllowance: 0, ticketIncentive: 0, installIncentive: 0 };
    for (const key of Object.keys(amounts) as (keyof typeof amounts)[]) {
      const value = Number(body[key] ?? 0);
      if (!Number.isInteger(value) || value < 0 || value > 1_000_000_000) {
        return NextResponse.json({ error: 'Nominal gaji harus berupa angka bulat 0 atau lebih.' }, { status: 400 });
      }
      amounts[key] = value;
    }

    // Verify staff belongs to tenant
    const staff = await prisma.staff.findFirst({
      where: { id: staffId, tenantId: user.tenantId },
    });

    if (!staff) {
      return NextResponse.json({ error: 'Karyawan tidak ditemukan.' }, { status: 404 });
    }

    const profile = await prisma.payrollProfile.upsert({
      where: { staffId },
      update: amounts,
      create: { tenantId: user.tenantId, staffId, ...amounts },
    });

    return NextResponse.json(profile);
  } catch (error) {
    return serverError(error, 'api/hr/payroll-profiles', 'Terjadi kesalahan internal sistem.');
  }
}
