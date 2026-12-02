/**
 * Churn analysis: offline time between sessions really counts (it was always
 * 0), so customers who are often offline get the matching risk factor.
 */
import { describe, it, expect, beforeEach, afterAll } from 'vitest';
import prisma from '@/lib/prisma';
import { signToken } from '@/lib/jwt';
import { sessionDowntime } from '@/lib/churn';
import { call } from './helpers/request';
import * as churnApi from '@/app/api/analytics/churn/route';

const T = 'tenant-churn';
const C = `${T}-c`;
const h = (hoursAgo: number) => new Date(Date.now() - hoursAgo * 3600_000);

describe('sessionDowntime', () => {
  it('counts the gap from a disconnect to the next connect, and an open outage until now', () => {
    const now = new Date('2031-01-08T12:00:00Z');
    const at = (iso: string) => new Date(`2031-01-${iso}Z`);
    const sessions = [
      { connectedAt: at('05T00:00:00'), disconnectedAt: at('05T10:00:00') }, // off 10:00 -> 12:00 (2 h)
      { connectedAt: at('05T12:00:00'), disconnectedAt: at('07T12:00:00') }, // off until now (24 h)
    ];
    expect(sessionDowntime(sessions, now)).toEqual({ disconnectCount: 2, totalDowntimeMinutes: 26 * 60 });
    expect(sessionDowntime([{ connectedAt: at('05T00:00:00'), disconnectedAt: null }], now)).toEqual({ disconnectCount: 0, totalDowntimeMinutes: 0 });
  });

  it('does not depend on the order sessions are given in', () => {
    const now = new Date('2031-01-08T12:00:00Z');
    const a = { connectedAt: new Date('2031-01-05T00:00:00Z'), disconnectedAt: new Date('2031-01-05T10:00:00Z') };
    const b = { connectedAt: new Date('2031-01-05T12:00:00Z'), disconnectedAt: null };
    expect(sessionDowntime([b, a], now)).toEqual({ disconnectCount: 1, totalDowntimeMinutes: 120 });
  });
});

describe('churn analysis', () => {
  const reset = async () => {
    await prisma.customerAnalytics.deleteMany({ where: { customerId: C } });
    await prisma.customerSessionHistory.deleteMany({ where: { tenantId: T } });
    await prisma.customer.deleteMany({ where: { tenantId: T } });
    await prisma.staff.deleteMany({ where: { tenantId: T } });
    await prisma.package.deleteMany({ where: { tenantId: T } });
    await prisma.router.deleteMany({ where: { tenantId: T } });
  };
  beforeEach(async () => {
    await reset();
    await prisma.tenant.upsert({ where: { id: T }, update: { churnAlgorithmMode: 'HEURISTIC' }, create: { id: T, name: 'ISP Churn', slug: T } });
    await prisma.router.create({ data: { id: `${T}-r`, tenantId: T, name: 'R', host: '192.0.2.50', username: 'a', password: 'b' } });
    await prisma.package.create({ data: { id: `${T}-p`, tenantId: T, name: 'P', price: 1, speed: '1M', profileName: 'p' } });
    await prisma.staff.create({ data: { id: `${T}-owner`, tenantId: T, name: 'Owner', username: `${T}-owner`, passwordHash: 'x', role: 'owner' } });
    await prisma.customer.create({ data: { id: C, tenantId: T, routerId: `${T}-r`, packageId: `${T}-p`, name: 'C', status: 'active' } });
  });
  afterAll(reset);

  it('flags a customer who was offline for most of a day', async () => {
    await prisma.customerSessionHistory.create({ data: { tenantId: T, customerId: C, routerId: `${T}-r`, connectedAt: h(48), disconnectedAt: h(30) } });
    await prisma.customerSessionHistory.create({ data: { tenantId: T, customerId: C, routerId: `${T}-r`, connectedAt: h(10) } }); // 20 h offline in between
    const tok = await signToken({ id: `${T}-owner`, username: 'o', role: 'owner', tenantId: T, type: 'staff' }, '1h');
    const res = await call(churnApi.POST, '/api/analytics/churn', { token: tok, body: {} });
    expect(res.status).toBe(200);
    expect(res.json.results[0].riskFactors.join(' ')).toMatch(/waktu offline tinggi \(20 jam/);
  });
});
