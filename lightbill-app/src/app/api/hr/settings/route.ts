import { NextRequest, NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { requireStaff } from '@/lib/auth';
import { Action } from '@/lib/permissions';
import { serverError } from '@/lib/http';

export async function GET(req: NextRequest) {
  const guard = await requireStaff(req, Action.MANAGE_PAYROLL);
  if (!guard.ok) return guard.response;
  const user = guard.user;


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
  const guard = await requireStaff(req, Action.MANAGE_PAYROLL);
  if (!guard.ok) return guard.response;
  const user = guard.user;


  try {
    const body = await req.json();
    const { payrollTicketSlaHours, payrollAttendanceMode, payrollTaxDeduction } = body;

    const invalid = (payrollTicketSlaHours !== undefined && !(Number.isInteger(payrollTicketSlaHours) && payrollTicketSlaHours > 0 && payrollTicketSlaHours <= 8760))
      || (payrollAttendanceMode !== undefined && !['IN_ONLY', 'IN_AND_OUT'].includes(payrollAttendanceMode))
      || (payrollTaxDeduction !== undefined && !['NONE', 'PERCENTAGE'].includes(payrollTaxDeduction));
    if (invalid) return NextResponse.json({ error: 'Pengaturan penggajian tidak valid.' }, { status: 400 });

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
  } catch (error) {
    return serverError(error, 'api/hr/settings', 'Internal Server Error');
  }
}
