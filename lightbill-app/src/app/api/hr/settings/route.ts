import { NextRequest, NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { requireStaff } from '@/lib/auth';
import { Action } from '@/lib/permissions';
import { serverError } from '@/lib/http';
import { automaticDeduction } from '@/lib/payroll';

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
    return NextResponse.json({ error: 'ISP tidak ditemukan.' }, { status: 404 });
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

    const { updated, slipsUpdated } = await prisma.$transaction(async (tx) => {
      const before = await tx.tenant.findUniqueOrThrow({ where: { id: user.tenantId }, select: { payrollTaxDeduction: true } });
      const updated = await tx.tenant.update({
        where: { id: user.tenantId },
        data: { payrollTicketSlaHours, payrollAttendanceMode, payrollTaxDeduction },
        select: { payrollTicketSlaHours: true, payrollAttendanceMode: true, payrollTaxDeduction: true },
      });
      // Unpaid slips that still carry the old automatic deduction follow the new
      // setting. Later it would look like an amount typed by hand, which
      // calculating again keeps.
      let slipsUpdated = 0;
      if (updated.payrollTaxDeduction !== before.payrollTaxDeduction) {
        for (const slip of await tx.payroll.findMany({ where: { tenantId: user.tenantId, status: 'DRAFT' } })) {
          if (slip.totalDeduction !== automaticDeduction(before.payrollTaxDeduction, slip.baseSalary)) continue;
          const totalDeduction = automaticDeduction(updated.payrollTaxDeduction, slip.baseSalary);
          if (totalDeduction === slip.totalDeduction) continue;
          await tx.payroll.update({
            where: { id: slip.id },
            data: { totalDeduction, netSalary: slip.baseSalary + slip.totalAllowance + slip.totalIncentive - totalDeduction },
          });
          slipsUpdated++;
        }
      }
      return { updated, slipsUpdated };
    });

    return NextResponse.json({ ...updated, slipsUpdated });
  } catch (error) {
    return serverError(error, 'api/hr/settings', 'Terjadi kesalahan internal sistem.');
  }
}
