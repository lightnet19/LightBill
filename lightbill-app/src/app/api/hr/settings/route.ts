import { NextRequest, NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { getAuthUser, unauthorized } from '@/lib/auth';

export async function GET(req: NextRequest) {
  const user = await getAuthUser(req);
  if (!user) return unauthorized();

  if (user.role !== 'admin') {
    return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
  }

  const tenant = await prisma.tenant.findUnique({
    where: { id: user.tenantId },
    select: {
      payrollTicketSlaHours: true,
      payrollAttendanceMode: true,
      payrollTaxDeduction: true,
    },
  });

  if (!tenant) {
    return NextResponse.json({ error: 'Tenant not found' }, { status: 404 });
  }

  return NextResponse.json(tenant);
}

export async function PUT(req: NextRequest) {
  const user = await getAuthUser(req);
  if (!user) return unauthorized();

  if (user.role !== 'admin') {
    return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
  }

  try {
    const body = await req.json();
    const { payrollTicketSlaHours, payrollAttendanceMode, payrollTaxDeduction } = body;

    const updated = await prisma.tenant.update({
      where: { id: user.tenantId },
      data: {
        payrollTicketSlaHours: typeof payrollTicketSlaHours === 'number' ? payrollTicketSlaHours : undefined,
        payrollAttendanceMode: typeof payrollAttendanceMode === 'string' ? payrollAttendanceMode : undefined,
        payrollTaxDeduction: typeof payrollTaxDeduction === 'string' ? payrollTaxDeduction : undefined,
      },
      select: {
        payrollTicketSlaHours: true,
        payrollAttendanceMode: true,
        payrollTaxDeduction: true,
      },
    });

    return NextResponse.json(updated);
  } catch (error: any) {
    return NextResponse.json({ error: error.message || 'Internal Server Error' }, { status: 500 });
  }
}
