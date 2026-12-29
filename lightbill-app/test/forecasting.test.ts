/**
 * Revenue forecast: built only from the ISP's own data (collected amounts,
 * months in the ISP's time zone), never from sample numbers.
 */
import { describe, it, expect, beforeEach, afterEach, afterAll, vi } from 'vitest';
import prisma from '@/lib/prisma';
import { signToken } from '@/lib/jwt';
import { call } from './helpers/request';
import * as forecastApi from '@/app/api/analytics/forecasting/route';

describe('revenue forecast', () => {
  const F = 'tenant-forecast';
  const forecast = async () => {
    const tok = await signToken({ id: `${F}-owner`, username: 'o', role: 'owner', tenantId: F, type: 'staff' }, '1h');
    return call(forecastApi.GET, '/api/analytics/forecasting', { token: tok });
  };
  const cleanup = async () => {
    await prisma.financialForecast.deleteMany({ where: { tenantId: F } });
    await prisma.invoice.deleteMany({ where: { tenantId: F } });
    await prisma.customer.deleteMany({ where: { tenantId: F } });
    await prisma.staff.deleteMany({ where: { tenantId: F } });
    await prisma.package.deleteMany({ where: { tenantId: F } });
    await prisma.router.deleteMany({ where: { tenantId: F } });
  };
  beforeEach(async () => {
    await cleanup();
    await prisma.tenant.upsert({ where: { id: F }, update: {}, create: { id: F, name: 'ISP Forecast', slug: F } });
    await prisma.staff.create({ data: { id: `${F}-owner`, tenantId: F, name: 'Owner', username: `${F}-owner`, passwordHash: 'x', role: 'owner' } });
  });
  beforeEach(() => { vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(new Date('2031-03-20T05:00:00Z')); });
  afterEach(() => { vi.useRealTimers(); });
  afterAll(cleanup);

  it('shows no sample numbers and stores nothing for an ISP without history', async () => {
    const res = await forecast();
    expect(res.status).toBe(200);
    expect(res.json).toMatchObject({ history: [], forecast: [], insufficientData: true });
    expect(await prisma.financialForecast.count({ where: { tenantId: F } })).toBe(0);
  });

  it('counts collected revenue (incl. tax and fees) and joins in the WIB month', async () => {
    await prisma.router.create({ data: { id: `${F}-r`, tenantId: F, name: 'R', host: '192.0.2.40', username: 'a', password: 'b' } });
    await prisma.package.create({ data: { id: `${F}-p`, tenantId: F, name: 'P', price: 1, speed: '1M', profileName: 'p' } });
    // Installed 1 March 2031, 06:00 WIB = 28 February 23:00 UTC
    await prisma.customer.create({ data: { id: `${F}-c`, tenantId: F, routerId: `${F}-r`, packageId: `${F}-p`, name: 'C', status: 'active', installDate: new Date('2031-02-28T23:00:00Z') } });
    await prisma.invoice.create({ data: { tenantId: F, customerId: `${F}-c`, period: '2031-03', amount: 100000, totalAmount: 113000, paidAmount: 113000, status: 'lunas', paidDate: new Date('2031-03-05'), dueDate: new Date('2031-03-10') } });
    const res = await forecast();
    expect(res.json.history).toEqual([{ monthStr: '2031-03', revenue: 113000, customers: 1 }]);
  });

  it('ignores months paid in advance and does not read the running month as a fall', async () => {
    await prisma.router.create({ data: { id: `${F}-r`, tenantId: F, name: 'R', host: '192.0.2.40', username: 'a', password: 'b' } });
    await prisma.package.create({ data: { id: `${F}-p`, tenantId: F, name: 'P', price: 1, speed: '1M', profileName: 'p' } });
    await prisma.customer.create({ data: { id: `${F}-c`, tenantId: F, routerId: `${F}-r`, packageId: `${F}-p`, name: 'C', status: 'active', installDate: new Date('2031-01-02') } });
    for (const [period, paid] of [['2031-01', 100000], ['2031-02', 100000], ['2031-03', 5000], ['2031-09', 100000]] as const) {
      await prisma.invoice.create({ data: { tenantId: F, customerId: `${F}-c`, period, amount: paid, totalAmount: paid, paidAmount: paid, status: 'lunas', paidDate: new Date('2031-03-02'), dueDate: new Date('2031-03-10') } });
    }
    const res = await forecast();
    expect(res.json.history.map((h: { monthStr: string }) => h.monthStr)).toEqual(['2031-01', '2031-02', '2031-03']);
    expect(res.json.forecast[0]).toMatchObject({ monthStr: '2031-04', revenue: 100000 });
  });
});
