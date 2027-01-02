import { NextRequest } from 'next/server';
import prisma from '@/lib/prisma';
import { requireStaff } from '@/lib/auth';
import { Action, can } from '@/lib/permissions';
import { serverError } from '@/lib/http';
import { HANDOVER_METHODS } from '@/lib/commission-fee';
import { startOfZonedDay, zonedParts } from '@/lib/time';

const HISTORY = 30;

/** Own cash for whoever takes money; everyone's for those who receive it. */
export async function GET(req: NextRequest) {
  const guard = await requireStaff(req, Action.COLLECT_PAYMENTS);
  if (!guard.ok) return guard.response;
  const user = guard.user;
  try {
    const manage = can(user, Action.MANAGE_PAYROLL);
    const own = manage ? {} : { staffId: user.id };
    const month = startOfZonedDay({ ...zonedParts(new Date(), user.timezone), day: 1 }, user.timezone);
    const mine = { tenantId: user.tenantId, ...own };
    const [staff, balances, kept, fees, deposits, tenant] = await Promise.all([
      prisma.staff.findMany({
        where: { tenantId: user.tenantId, ...(manage ? {} : { id: user.id }) },
        select: { id: true, name: true, role: true, isActive: true, commissionType: true, commissionValue: true, commissionPayout: true },
        orderBy: { name: 'asc' },
      }),
      prisma.cashEntry.groupBy({ by: ['staffId'], where: mine, _sum: { amount: true } }),
      prisma.cashEntry.groupBy({ by: ['staffId'], where: { ...mine, kind: 'komisi', createdAt: { gte: month } }, _sum: { amount: true } }),
      prisma.incentiveLog.groupBy({ by: ['staffId'], where: { ...mine, type: 'COLLECTION', createdAt: { gte: month } }, _sum: { amount: true } }),
      prisma.cashEntry.findMany({ where: { ...mine, kind: 'setoran' }, orderBy: { createdAt: 'desc' }, take: HISTORY }),
      prisma.tenant.findUniqueOrThrow({ where: { id: user.tenantId }, select: { cashMethods: true } }),
    ]);
    const names = new Map((await prisma.staff.findMany({ where: { tenantId: user.tenantId }, select: { id: true, name: true } })).map((s) => [s.id, s.name]));
    const rows = staff
      .map((s) => ({
        ...s,
        held: balances.find((r) => r.staffId === s.id)?._sum.amount ?? 0,
        commission: (fees.find((r) => r.staffId === s.id)?._sum.amount ?? 0) - (kept.find((r) => r.staffId === s.id)?._sum.amount ?? 0),
      }))
      .filter((s) => !manage || s.held !== 0 || s.commission !== 0 || (s.isActive && can(s.role, Action.COLLECT_PAYMENTS)));
    return Response.json({
      manage,
      methods: tenant.cashMethods.split(','),
      staff: rows,
      deposits: deposits.map((d) => ({ id: d.id, amount: -d.amount, note: d.note, createdAt: d.createdAt, staff: names.get(d.staffId) ?? '-', receivedBy: names.get(d.createdById) ?? '-' })),
    });
  } catch (error) {
    return serverError(error, 'api/setoran GET');
  }
}

/** Record cash received from a staff member. */
export async function POST(req: NextRequest) {
  const guard = await requireStaff(req, Action.MANAGE_PAYROLL);
  if (!guard.ok) return guard.response;
  const user = guard.user;
  try {
    const body = await req.json().catch(() => null);
    const amount = body?.amount;
    const note = typeof body?.note === 'string' ? body.note.trim().slice(0, 200) : '';
    if (typeof amount !== 'number' || !Number.isFinite(amount) || amount <= 0) {
      return Response.json({ error: 'Nominal setoran harus lebih dari nol.' }, { status: 400 });
    }
    const staff = await prisma.staff.findFirst({ where: { id: String(body.staffId ?? ''), tenantId: user.tenantId }, select: { id: true } });
    if (!staff) return Response.json({ error: 'Karyawan tidak ditemukan.' }, { status: 404 });

    const saved = await prisma.$transaction(async (tx) => {
      // Holds this person's row, so two deposits cannot both count the same cash.
      await tx.staff.update({ where: { id: staff.id }, data: { updatedAt: new Date() } });
      const held = await tx.cashEntry.aggregate({ where: { tenantId: user.tenantId, staffId: staff.id }, _sum: { amount: true } });
      if (amount > (held._sum.amount ?? 0)) return null;
      return tx.cashEntry.create({ data: { tenantId: user.tenantId, staffId: staff.id, kind: 'setoran', amount: -amount, note: note || null, createdById: user.id } });
    });
    if (!saved) return Response.json({ error: 'Nominal melebihi uang tunai yang belum disetor. Muat ulang halaman, lalu periksa lagi.' }, { status: 409 });
    return Response.json({ success: true });
  } catch (error) {
    return serverError(error, 'api/setoran POST');
  }
}

/** The ISP's rules: which payments are handed over, and each person's commission. */
export async function PUT(req: NextRequest) {
  const guard = await requireStaff(req, Action.MANAGE_PAYROLL);
  if (!guard.ok) return guard.response;
  const user = guard.user;
  try {
    const body = await req.json().catch(() => null);
    if (body?.methods !== undefined) {
      if (!Array.isArray(body.methods)) return Response.json({ error: 'Pilihan cara bayar tidak valid.' }, { status: 400 });
      // Cash in someone's pocket is always owed to the ISP.
      const methods = HANDOVER_METHODS.filter((m) => m === 'tunai' || body.methods.includes(m));
      await prisma.tenant.update({ where: { id: user.tenantId }, data: { cashMethods: methods.join(',') } });
      return Response.json({ success: true });
    }
    const type = body?.type === 'flat' || body?.type === 'percentage' ? body.type : null;
    const value = type ? body.value : 0;
    if (typeof value !== 'number' || !Number.isFinite(value) || value < 0 || (type === 'percentage' && value > 100)) {
      return Response.json({ error: 'Besar komisi tidak valid (persentase paling banyak 100).' }, { status: 400 });
    }
    const payout = body.payout === 'potong' ? 'potong' : 'payroll';
    const res = await prisma.staff.updateMany({ where: { id: String(body?.staffId ?? ''), tenantId: user.tenantId }, data: { commissionType: type, commissionValue: value, commissionPayout: payout } });
    if (res.count === 0) return Response.json({ error: 'Karyawan tidak ditemukan.' }, { status: 404 });
    return Response.json({ success: true });
  } catch (error) {
    return serverError(error, 'api/setoran PUT');
  }
}
