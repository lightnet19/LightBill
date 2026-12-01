import type { Prisma } from '@prisma/client';
import { NextRequest, NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { requireAnyStaff } from '@/lib/auth';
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

  const [yearStr, monthStr] = period.split('-');
  const year = parseInt(yearStr);
  const month = parseInt(monthStr) - 1;

  const startDate = new Date(Date.UTC(year, month, 1, 0, 0, 0));
  const endDate = new Date(Date.UTC(year, month + 1, 0, 23, 59, 59, 999));

  const whereClause: Prisma.IncentiveLogWhereInput = {
    tenantId: user.tenantId,
    createdAt: {
      gte: startDate,
      lte: endDate,
    },
  };

  if (!can(user, Action.MANAGE_PAYROLL)) {
    whereClause.staffId = user.id;
  } else {
    // If admin is viewing, they can optionally filter by staffId
    const staffId = searchParams.get('staffId');
    if (staffId) {
      whereClause.staffId = staffId;
    }
  }

  try {
    const logs = await prisma.incentiveLog.findMany({
      where: whereClause,
      orderBy: { createdAt: 'desc' },
    });

    return NextResponse.json(logs);
  } catch (error) {
    return serverError(error, 'api/hr/incentives', 'Internal Server Error');
  }
}
