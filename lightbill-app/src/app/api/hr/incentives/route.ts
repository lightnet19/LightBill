import type { Prisma } from '@prisma/client';
import { NextRequest, NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { requireAnyStaff } from '@/lib/auth';
import { Action, can } from '@/lib/permissions';
import { daysInMonth, endOfZonedDay, startOfZonedDay } from '@/lib/time';
import { serverError } from '@/lib/http';

export async function GET(req: NextRequest) {
  const guard = await requireAnyStaff(req);
  if (!guard.ok) return guard.response;
  const user = guard.user;

  const { searchParams } = new URL(req.url);
  const period = searchParams.get('period'); // YYYY-MM

  if (!period) {
    return NextResponse.json({ error: 'Periode wajib diisi.' }, { status: 400 });
  }

  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(period)) {
    return NextResponse.json({ error: 'Periode harus berformat YYYY-MM.' }, { status: 400 });
  }
  // Same month boundaries as payroll: the ISP's timezone.
  const [year, month] = period.split('-').map(Number);
  const startDate = startOfZonedDay({ year, month, day: 1 }, user.timezone);
  const endDate = endOfZonedDay({ year, month, day: daysInMonth(year, month) }, user.timezone);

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
    return serverError(error, 'api/hr/incentives', 'Terjadi kesalahan internal sistem.');
  }
}
