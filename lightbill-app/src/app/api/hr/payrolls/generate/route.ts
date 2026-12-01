import type { Prisma } from '@prisma/client';
import { NextRequest, NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { requireAnyStaff, requireStaff } from '@/lib/auth';
import { Action, can } from '@/lib/permissions';
import { serverError } from '@/lib/http';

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

    if (!period || !/^\d{4}-\d{2}$/.test(period)) {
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

    const [yearStr, monthStr] = period.split('-');
    const year = parseInt(yearStr);
    const month = parseInt(monthStr) - 1;

    const startDate = new Date(Date.UTC(year, month, 1, 0, 0, 0));
    const endDate = new Date(Date.UTC(year, month + 1, 0, 23, 59, 59, 999));

    const results = [];

    for (const staff of staffList) {
      const profile = staff.payrollProfile;
      if (!profile) continue; // Skip staff without payroll configuration

      // 1. Calculate Attendances
      const attendances = await prisma.attendance.findMany({
        where: {
          tenantId: user.tenantId,
          staffId: staff.id,
          createdAt: {
            gte: startDate,
            lte: endDate,
          },
        },
        orderBy: { createdAt: 'asc' },
      });

      const grouped = new Map<string, { ins: boolean; outs: boolean }>();
      for (const att of attendances) {
        const dateStr = att.createdAt.toISOString().split('T')[0];
        if (!grouped.has(dateStr)) {
          grouped.set(dateStr, { ins: false, outs: false });
        }
        const status = grouped.get(dateStr)!;
        if (att.type === 'in') status.ins = true;
        if (att.type === 'out') status.outs = true;
      }

      let attendedDays = 0;
      for (const [_, status] of grouped) {
        if (payrollAttendanceMode === 'IN_AND_OUT') {
          if (status.ins && status.outs) {
            attendedDays++;
          }
        } else {
          // IN_ONLY
          if (status.ins) {
            attendedDays++;
          }
        }
      }

      const totalAllowance = attendedDays * profile.dailyAllowance;

      // 2. Sum Incentives
      const incentives = await prisma.incentiveLog.findMany({
        where: {
          tenantId: user.tenantId,
          staffId: staff.id,
          createdAt: {
            gte: startDate,
            lte: endDate,
          },
        },
      });

      const totalIncentive = incentives.reduce((sum: number, item) => sum + item.amount, 0);

      // 3. Tax / Deduction logic
      let totalDeduction = 0;
      if (payrollTaxDeduction === 'PERCENTAGE') {
        // Assume 5% of base salary as tax deduction
        totalDeduction = Math.round(profile.baseSalary * 0.05);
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

    return NextResponse.json({ success: true, count: results.length, data: results });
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
