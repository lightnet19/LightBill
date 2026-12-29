/** A bill held for a temporary stop is not an unpaid debt in the churn score. */
import { describe, it, expect, afterEach } from 'vitest';
import prisma from '@/lib/prisma';
import { call } from './helpers/request';
import { staffToken } from './helpers/auth';
import { FX } from './setup/fixtures';
import * as churn from '@/app/api/analytics/churn/route';

const C = 'cust-churn-held';
afterEach(async () => {
  await prisma.invoice.deleteMany({ where: { customerId: C } });
  await prisma.customerAnalytics.deleteMany({ where: { customerId: C } });
  await prisma.customer.deleteMany({ where: { id: C } });
});

describe('churn score', () => {
  it('counts an overdue bill, not one that is held or a draft', async () => {
    await prisma.customer.create({ data: { id: C, tenantId: FX.tenantId, routerId: FX.routerId, packageId: FX.packageId, name: 'Churn', status: 'active' } });
    const inv = await prisma.invoice.create({ data: { tenantId: FX.tenantId, customerId: C, period: '2020-01', amount: 1, status: 'isolir', dueDate: new Date('2020-01-05') } });
    const score = async (status: string) => {
      await prisma.invoice.update({ where: { id: inv.id }, data: { status } });
      expect((await call(churn.POST, '/x', { token: await staffToken('admin'), body: { customerId: C } })).status).toBe(200);
      return (await prisma.customerAnalytics.findUniqueOrThrow({ where: { customerId: C } })).churnRiskScore;
    };
    const held = await score('isolir');
    expect(await score('draft')).toBe(held);
    expect(await score('jatuh_tempo')).toBeGreaterThan(held);
  });
});
