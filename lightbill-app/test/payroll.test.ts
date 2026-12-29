/**
 * Payroll generation counts attendance days and incentives in the ISP's
 * time zone, never rewrites a payroll that was already paid, and only
 * accepts sensible edits.
 */
import { describe, it, expect, beforeEach, afterAll } from 'vitest';
import prisma from '@/lib/prisma';
import { signToken } from '@/lib/jwt';
import { call } from './helpers/request';
import * as payrollApi from '@/app/api/hr/payrolls/generate/route';

const T = 'tenant-payroll';
const ADMIN = `${T}-admin`;
const TEK = `${T}-tek`;
const PERIOD = '2031-03';

const token = (id: string, role: string) => signToken({ id, username: id, role, tenantId: T, type: 'staff' }, '1h');

async function reset() {
  for (const m of ['payroll', 'attendance', 'incentiveLog', 'payrollProfile'] as const) {
    await (prisma[m] as unknown as { deleteMany: (a: unknown) => Promise<unknown> }).deleteMany({ where: { tenantId: T } });
  }
  await prisma.staff.deleteMany({ where: { tenantId: T } });
  await prisma.tenant.upsert({
    where: { id: T }, update: { payrollAttendanceMode: 'IN_AND_OUT', payrollTaxDeduction: 'NONE' },
    create: { id: T, name: 'ISP Payroll', slug: T, payrollAttendanceMode: 'IN_AND_OUT', payrollTaxDeduction: 'NONE' },
  });
  await prisma.staff.create({ data: { id: ADMIN, tenantId: T, name: 'Admin', username: ADMIN, passwordHash: 'x', role: 'admin' } });
  await prisma.staff.create({ data: { id: TEK, tenantId: T, name: 'Teknisi', username: TEK, passwordHash: 'x', role: 'teknisi' } });
  await prisma.payrollProfile.create({ data: { tenantId: T, staffId: TEK, baseSalary: 3000000, dailyAllowance: 50000 } });
}

const attend = (type: 'in' | 'out', iso: string) =>
  prisma.attendance.create({ data: { tenantId: T, staffId: TEK, type, createdAt: new Date(iso) } });

async function generate() {
  const res = await call(payrollApi.POST, '/api/hr/payrolls/generate', { token: await token(ADMIN, 'admin'), body: { period: PERIOD } });
  expect(res.status).toBe(200);
  return prisma.payroll.findUnique({ where: { staffId_period: { staffId: TEK, period: PERIOD } } });
}

beforeEach(reset);
afterAll(async () => {
  await reset();
  await prisma.payrollProfile.deleteMany({ where: { tenantId: T } });
  await prisma.staff.deleteMany({ where: { tenantId: T } });
});

describe('payroll generation', () => {
  it('counts an early-morning shift (WIB) as one day worked', async () => {
    // 10 March 06:30–15:00 WIB = 9 March 23:30 UTC – 10 March 08:00 UTC
    await attend('in', '2031-03-09T23:30:00Z');
    await attend('out', '2031-03-10T08:00:00Z');
    const p = await generate();
    expect(p).toMatchObject({ totalAllowance: 50000, netSalary: 3050000 });
  });

  it('counts the month in WIB: 1 March 06:00 belongs to March, 1 April 06:00 does not', async () => {
    await attend('in', '2031-02-28T23:00:00Z'); // 1 March 06:00 WIB
    await attend('out', '2031-03-01T09:00:00Z');
    await attend('in', '2031-03-31T23:00:00Z'); // 1 April 06:00 WIB
    await attend('out', '2031-04-01T09:00:00Z');
    await prisma.incentiveLog.create({ data: { tenantId: T, staffId: TEK, type: 'INSTALLATION_DONE', amount: 25000, referenceId: 'ref-25000', createdAt: new Date('2031-02-28T20:00:00Z') } }); // 1 March 03:00 WIB
    await prisma.incentiveLog.create({ data: { tenantId: T, staffId: TEK, type: 'INSTALLATION_DONE', amount: 99000, referenceId: 'ref-99000', createdAt: new Date('2031-03-31T20:00:00Z') } }); // 1 April 03:00 WIB
    const p = await generate();
    expect(p).toMatchObject({ totalAllowance: 50000, totalIncentive: 25000 });
  });

  it('does not change a payroll that was already paid', async () => {
    await attend('in', '2031-03-10T01:00:00Z');
    await attend('out', '2031-03-10T09:00:00Z');
    const first = await generate();
    await prisma.payroll.update({ where: { id: first!.id }, data: { status: 'PAID' } });
    await prisma.incentiveLog.create({ data: { tenantId: T, staffId: TEK, type: 'INSTALLATION_DONE', amount: 75000, referenceId: 'ref-75000', createdAt: new Date('2031-03-20T03:00:00Z') } });
    const again = await generate();
    expect(again).toMatchObject({ status: 'PAID', netSalary: first!.netSalary, totalIncentive: 0 });
  });

  it('a technician sees only their own payroll', async () => {
    await generate();
    const res = await call(payrollApi.GET, `/api/hr/payrolls/generate?period=${PERIOD}`, { token: await token(TEK, 'teknisi') });
    expect(res.json.map((p: { staffId: string }) => p.staffId)).toEqual([TEK]);
  });
});

describe('payroll edits', () => {
  const edit = async (body: Record<string, unknown>) =>
    call(payrollApi.PUT, '/api/hr/payrolls/generate', { method: 'PUT', token: await token(ADMIN, 'admin'), body });

  it('accepts only DRAFT or PAID as status', async () => {
    const p = (await generate())!;
    expect((await edit({ id: p.id, status: 'BONUS' })).status).toBe(400);
    expect((await edit({ id: p.id, status: 'PAID' })).status).toBe(200);
  });

  it('rejects a negative deduction or one larger than the gross salary', async () => {
    const p = (await generate())!;
    expect((await edit({ id: p.id, totalDeduction: -100000 })).status).toBe(400);
    expect((await edit({ id: p.id, totalDeduction: 9_000_000 })).status).toBe(400);
    expect((await edit({ id: p.id, totalDeduction: 100000 })).status).toBe(200);
    expect((await prisma.payroll.findUnique({ where: { id: p.id } }))!.netSalary).toBe(2900000);
  });

  it('does not change the amounts of a paid payroll', async () => {
    const p = (await generate())!;
    await edit({ id: p.id, status: 'PAID' });
    expect((await edit({ id: p.id, totalDeduction: 100000 })).status).toBe(409);
  });
});

describe('generating again with a deduction entered by hand', () => {
  const deduct = async (id: string, totalDeduction: number) =>
    expect((await call(payrollApi.PUT, '/x', { method: 'PUT', token: await token(ADMIN, 'admin'), body: { id, totalDeduction } })).status).toBe(200);

  it('keeps it, and still picks up new attendance', async () => {
    const first = await generate();
    await deduct(first!.id, 200000); // a cash advance
    await attend('in', '2031-03-10T01:00:00Z');
    await attend('out', '2031-03-10T09:00:00Z');
    expect(await generate()).toMatchObject({ totalDeduction: 200000, totalAllowance: 50000, netSalary: 2850000 });
  });

  it('keeps it over the percentage deduction', async () => {
    await prisma.tenant.update({ where: { id: T }, data: { payrollTaxDeduction: 'PERCENTAGE' } });
    const first = await generate();
    expect(first).toMatchObject({ totalDeduction: 150000 });
    await deduct(first!.id, 400000);
    expect(await generate()).toMatchObject({ totalDeduction: 400000, netSalary: 2600000 });
  });

  it('still recalculates an untouched percentage deduction', async () => {
    await prisma.tenant.update({ where: { id: T }, data: { payrollTaxDeduction: 'PERCENTAGE' } });
    await generate();
    await prisma.payrollProfile.update({ where: { staffId: TEK }, data: { baseSalary: 4000000 } });
    expect(await generate()).toMatchObject({ totalDeduction: 200000, netSalary: 3800000 });
  });
});
