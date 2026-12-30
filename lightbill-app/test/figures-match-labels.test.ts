/** Figures and lists show what their label says: this month, today, number of friends. */
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import prisma from '@/lib/prisma';
import { signToken } from '@/lib/jwt';
import { signClientToken } from '@/lib/auth-client';
import { call } from './helpers/request';
import { clockTime, formatDateTime } from '@/lib/api';
import * as dashboard from '@/app/api/dashboard/route';
import * as monthly from '@/app/api/finance/report/monthly/route';
import * as attendance from '@/app/api/attendance/route';
import * as referral from '@/app/api/client/referral/route';

const T = 'tenant-figures';
const token = (role: string) => signToken({ id: `${T}-${role}`, username: `${T}-${role}`, role, tenantId: T, type: 'staff' }, '1h');

async function clean() {
  await prisma.tenant.deleteMany({ where: { id: T } });
}

beforeAll(async () => {
  await clean();
  await prisma.tenant.create({ data: { id: T, name: 'ISP Angka', slug: T } });
  for (const role of ['owner', 'kasir', 'teknisi', 'noc']) {
    await prisma.staff.create({ data: { id: `${T}-${role}`, tenantId: T, name: role, username: `${T}-${role}`, passwordHash: 'x', role } });
  }
  await prisma.router.create({ data: { id: `${T}-r`, tenantId: T, name: 'R', host: '192.0.2.9', username: 'u', password: 'p' } });
  await prisma.package.create({ data: { id: `${T}-p`, tenantId: T, name: 'P', price: 100000, speed: '10M/10M', profileName: 'default' } });
  for (const c of ['me', 'friend1', 'friend2']) {
    await prisma.customer.create({ data: { id: `${T}-${c}`, tenantId: T, routerId: `${T}-r`, packageId: `${T}-p`, name: c, phone: '0812', address: 'x', status: 'active' } });
  }
});
afterAll(clean);

describe('home page', () => {
  const at = async <R>(iso: string, f: () => Promise<R>) => {
    vi.useFakeTimers({ toFake: ['Date'], now: new Date(iso) });
    try { return await f(); } finally { vi.useRealTimers(); }
  };

  it('"Pendapatan Bulan Ini" is this month only and equals the finance report', async () => {
    const bill = (period: string, paidDate: string, paidAmount: number | null) => prisma.invoice.create({
      data: { tenantId: T, customerId: `${T}-me`, period, amount: 100000, totalAmount: 111000, paidAmount, status: 'lunas', dueDate: new Date('2031-05-20'), paidDate: new Date(paidDate) },
    });
    await bill('2031-04', '2031-04-30T16:59:00Z', 111000); // 23:59 WIB, 30 April
    await bill('2031-05', '2031-04-30T17:00:00Z', 111000); // 00:00 WIB, 1 May
    await bill('2031-06', '2031-05-31T16:59:00Z', null); // paid ahead; an old record without the amount received
    const mitra = await prisma.mitra.create({ data: { tenantId: T, name: 'M', phone: '1' } });
    await prisma.mitraTransaction.create({ data: { tenantId: T, mitraId: mitra.id, type: 'purchase', amount: -45000, createdAt: new Date('2031-05-15') } });
    await prisma.mitraTransaction.create({ data: { tenantId: T, mitraId: mitra.id, type: 'purchase', amount: -45000, createdAt: new Date('2031-04-15') } });
    await at('2031-05-31T10:00:00Z', async () => {
      const { kpi } = (await call(dashboard.GET, '/x', { token: await token('kasir') })).json;
      expect(kpi).toMatchObject({ revenue: 267000, paidInvoices: 2 });
      const { summary } = (await call(monthly.GET, '/x?month=2031-05', { token: await token('kasir') })).json;
      expect(summary.total_income_cash + summary.total_income_transfer).toBe(kpi.revenue);
    });
  });

  it('shows money only to those who may open the finance reports', async () => {
    for (const role of ['teknisi', 'noc']) {
      const res = await call(dashboard.GET, '/x', { token: await token(role) });
      expect(res.json.kpi).toMatchObject({ revenue: null, tunggakan: null, totalCustomers: 3 });
    }
  });
});

it('attendance lists one day, today unless another is asked for', async () => {
  const add = (iso: Date) => prisma.attendance.create({ data: { tenantId: T, staffId: `${T}-teknisi`, type: 'in', createdAt: iso } });
  const now = await add(new Date());
  const old = await add(new Date('2026-03-01T17:30:00Z')); // 00:30 WIB, 2 March
  const ids = async (q: string) => (await call(attendance.GET, `/x${q}`, { token: await token('owner') })).json.attendances.map((a: { id: string }) => a.id);
  expect(await ids('')).toEqual([now.id]);
  expect(await ids('?date=')).toEqual([now.id]);
  expect(await ids('?date=2026-03-02')).toEqual([old.id]);
  expect(await ids('?date=2026-03-01')).toEqual([]);
});

it('counts invited friends, not their rewards', async () => {
  const me = `${T}-me`;
  const reward = (refereeId: string, beneficiaryId: string) => prisma.referralReward.create({ data: { tenantId: T, referrerId: me, refereeId, beneficiaryId, amount: 10000 } });
  await reward(`${T}-friend1`, me);
  await reward(`${T}-friend1`, `${T}-friend1`); // the friend's own bonus
  await reward(`${T}-friend1`, me); // the rest of a partly used reward
  await reward(`${T}-friend2`, me);
  const res = await call(referral.GET, '/x', { token: await signClientToken(me, T) });
  expect(res.json.stats.totalReferralsCount).toBe(2);
});

it('a time from another day carries its date', () => {
  const old = new Date(Date.now() - 3 * 24 * 3600 * 1000);
  expect(clockTime(old)).toBe(formatDateTime(old));
  expect(clockTime(new Date())).toMatch(/^\d{2}[.:]\d{2}$/);
});
