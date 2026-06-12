import { NextRequest, NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { getAuthUser, unauthorized } from '@/lib/auth';

export async function GET(req: NextRequest) {
  const user = await getAuthUser(req);
  if (!user) return unauthorized();

  if (user.role !== 'admin') {
    return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
  }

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
  const user = await getAuthUser(req);
  if (!user) return unauthorized();

  if (user.role !== 'admin') {
    return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
  }

  try {
    const body = await req.json();
    const { staffId, baseSalary, dailyAllowance, ticketIncentive, installIncentive } = body;

    if (!staffId) {
      return NextResponse.json({ error: 'Staff ID is required' }, { status: 400 });
    }

    // Verify staff belongs to tenant
    const staff = await prisma.staff.findFirst({
      where: { id: staffId, tenantId: user.tenantId },
    });

    if (!staff) {
      return NextResponse.json({ error: 'Staff not found' }, { status: 404 });
    }

    const profile = await prisma.payrollProfile.upsert({
      where: { staffId },
      update: {
        baseSalary: typeof baseSalary === 'number' ? baseSalary : 0,
        dailyAllowance: typeof dailyAllowance === 'number' ? dailyAllowance : 0,
        ticketIncentive: typeof ticketIncentive === 'number' ? ticketIncentive : 0,
        installIncentive: typeof installIncentive === 'number' ? installIncentive : 0,
      },
      create: {
        tenantId: user.tenantId,
        staffId,
        baseSalary: typeof baseSalary === 'number' ? baseSalary : 0,
        dailyAllowance: typeof dailyAllowance === 'number' ? dailyAllowance : 0,
        ticketIncentive: typeof ticketIncentive === 'number' ? ticketIncentive : 0,
        installIncentive: typeof installIncentive === 'number' ? installIncentive : 0,
      },
    });

    return NextResponse.json(profile);
  } catch (error: any) {
    return NextResponse.json({ error: error.message || 'Internal Server Error' }, { status: 500 });
  }
}
