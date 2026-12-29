import type { Prisma } from '@prisma/client';
import { NextRequest, NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { requireAnyStaff, requireStaff } from '@/lib/auth';
import { Action, can } from '@/lib/permissions';
import { serverError } from '@/lib/http';
import { payrollAmounts } from '@/lib/payroll';

const PAYROLL_STATUSES = ['DRAFT', 'PAID'];

export async function GET(req: NextRequest) {
  const guard = await requireAnyStaff(req);
  if (!guard.ok) return guard.response;
  const user = guard.user;

  const { searchParams } = new URL(req.url);
  const period = searchParams.get('period'); // YYYY-MM

  if (!period) {
    return NextResponse.json({ error: 'Period is required' }, { status: 400 });
  }

  // Allow admins to view all payrolls for the period, and technicians to view only their own
  const whereClause: Prisma.PayrollWhereInput = {
    tenantId: user.tenantId,
    period,
  };

  if (!can(user, Action.MANAGE_PAYROLL)) {
    whereClause.staffId = user.id;
  }

  const payrolls = await prisma.payroll.findMany({
    where: whereClause,
    include: {
      staff: {
        select: {
          id: true,
          name: true,
          username: true,
          role: true,
          avatar: true,
        },
      },
    },
    orderBy: { staff: { name: 'asc' } },
  });

  return NextResponse.json(payrolls);
}

export async function POST(req: NextRequest) {
  const guard = await requireStaff(req, Action.MANAGE_PAYROLL);
  if (!guard.ok) return guard.response;
  const user = guard.user;


  try {
    const body = await req.json();
    const { period } = body; // format YYYY-MM

    if (!period || !/^\d{4}-(0[1-9]|1[0-2])$/.test(period)) {
      return NextResponse.json({ error: 'Invalid or missing period (YYYY-MM)' }, { status: 400 });
    }

    const tenant = await prisma.tenant.findUnique({
      where: { id: user.tenantId },
      select: {
        payrollAttendanceMode: true,
        payrollTaxDeduction: true,
      },
    });

    if (!tenant) {
      return NextResponse.json({ error: 'Tenant not found' }, { status: 404 });
    }

    const { payrollAttendanceMode, payrollTaxDeduction } = tenant;

    // Fetch active staff with payroll profile
    const staffList = await prisma.staff.findMany({
      where: { tenantId: user.tenantId, isActive: true },
      include: { payrollProfile: true },
    });

    // A payroll that was already paid is never recalculated.
    const existing = new Map((await prisma.payroll.findMany({ where: { tenantId: user.tenantId, period } }))
      .map((p) => [p.staffId, p]));

    const results = [];
    const carried: { name: string; amount: number }[] = [];

    for (const staff of staffList) {
      const profile = staff.payrollProfile;
      if (!profile) continue; // Skip staff without payroll configuration
      const draft = existing.get(staff.id);
      if (draft && draft.status !== 'DRAFT') continue;

      const { carried: late, ...amounts } = await payrollAmounts(profile, period, payrollAttendanceMode);
      const { totalAllowance, totalIncentive } = amounts;
      if (late > 0) carried.push({ name: staff.name, amount: late });

      // Tax / Deduction logic
      // Assume 5% of base salary as tax deduction
      const taxOn = (base: number) => (payrollTaxDeduction === 'PERCENTAGE' ? Math.round(base * 0.05) : 0);
      let totalDeduction = taxOn(profile.baseSalary);
      // A deduction staff typed into the draft (cash advance, fine) stays.
      if (draft && draft.totalDeduction !== taxOn(draft.baseSalary)) {
        totalDeduction = Math.min(draft.totalDeduction, profile.baseSalary + totalAllowance + totalIncentive);
      }

      const netSalary = profile.baseSalary + totalAllowance + totalIncentive - totalDeduction;

      const payroll = await prisma.payroll.upsert({
        where: {
          staffId_period: {
            staffId: staff.id,
            period,
          },
        },
        update: {
          baseSalary: profile.baseSalary,
          totalAllowance,
          totalIncentive,
          totalDeduction,
          netSalary,
        },
        create: {
          tenantId: user.tenantId,
          staffId: staff.id,
          period,
          baseSalary: profile.baseSalary,
          totalAllowance,
          totalIncentive,
          totalDeduction,
          netSalary,
          status: 'DRAFT',
        },
      });

      results.push(payroll);
    }

    return NextResponse.json({ success: true, count: results.length, data: results, carried });
  } catch (error) {
    return serverError(error, 'api/hr/payrolls/generate', 'Internal Server Error');
  }
}

export async function PUT(req: NextRequest) {
  const guard = await requireStaff(req, Action.MANAGE_PAYROLL);
  if (!guard.ok) return guard.response;
  const user = guard.user;


  try {
    const body = await req.json();
    const { id, status, totalDeduction } = body;

    if (!id) {
      return NextResponse.json({ error: 'Payroll ID is required' }, { status: 400 });
    }

    // Verify payroll belongs to tenant
    const payroll = await prisma.payroll.findFirst({
      where: { id, tenantId: user.tenantId },
    });

    if (!payroll) {
      return NextResponse.json({ error: 'Payroll not found' }, { status: 404 });
    }

    if (status !== undefined && !PAYROLL_STATUSES.includes(status)) {
      return NextResponse.json({ error: 'Status payroll harus DRAFT atau PAID.' }, { status: 400 });
    }
    if (totalDeduction !== undefined) {
      const gross = payroll.baseSalary + payroll.totalAllowance + payroll.totalIncentive;
      if (typeof totalDeduction !== 'number' || !Number.isFinite(totalDeduction) || totalDeduction < 0 || totalDeduction > gross) {
        return NextResponse.json({ error: 'Potongan harus antara 0 dan total gaji kotor.' }, { status: 400 });
      }
      if (payroll.status !== 'DRAFT') {
        return NextResponse.json({ error: 'Payroll yang sudah dibayar tidak dapat diubah nominalnya.' }, { status: 409 });
      }
    }

    // Paid slips are final, so one that misses work done since is refused.
    if (status === 'PAID' && payroll.status === 'DRAFT') {
      const staff = await prisma.staff.findFirst({
        where: { id: payroll.staffId, isActive: true },
        include: { payrollProfile: true, tenant: { select: { payrollAttendanceMode: true } } },
      });
      if (staff?.payrollProfile) {
        const now = await payrollAmounts(staff.payrollProfile, payroll.period, staff.tenant.payrollAttendanceMode);
        if (now.baseSalary !== payroll.baseSalary || now.totalAllowance !== payroll.totalAllowance || now.totalIncentive !== payroll.totalIncentive) {
          return NextResponse.json({ error: 'Ada absensi, insentif, atau profil gaji yang berubah sejak slip ini dihitung. Hitung ulang gaji periode ini, periksa nominalnya, lalu tandai lunas.' }, { status: 409 });
        }
      }
    }

    const updateData: Prisma.PayrollUpdateInput = {};
    if (typeof status === 'string') {
      updateData.status = status;
    }
    if (typeof totalDeduction === 'number') {
      updateData.totalDeduction = totalDeduction;
      updateData.netSalary = payroll.baseSalary + payroll.totalAllowance + payroll.totalIncentive - totalDeduction;
    }

    const updatedPayroll = await prisma.payroll.update({
      where: { id },
      data: updateData,
    });

    return NextResponse.json(updatedPayroll);
  } catch (error) {
    return serverError(error, 'api/hr/payrolls/generate', 'Internal Server Error');
  }
}
