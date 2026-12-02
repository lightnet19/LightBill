/**
 * The customer's referral page lists rewards with the other party's name,
 * never their phone number.
 */
import { describe, it, expect, afterAll } from 'vitest';
import prisma from '@/lib/prisma';
import { call } from './helpers/request';
import { clientToken } from './helpers/auth';
import { FX } from './setup/fixtures';
import * as referralApi from '@/app/api/client/referral/route';

const NEW = 'cust-referred-friend';

afterAll(async () => {
  await prisma.referralReward.deleteMany({ where: { refereeId: NEW } });
  await prisma.customer.deleteMany({ where: { id: NEW } });
});

describe('client referral page', () => {
  it('does not reveal the phone number of the referred friend', async () => {
    await prisma.customer.create({ data: { id: NEW, tenantId: FX.tenantId, routerId: FX.routerId, packageId: FX.packageId, name: 'Teman Baru', phone: '081299998888', address: 'x', status: 'active' } });
    await prisma.referralReward.create({ data: { tenantId: FX.tenantId, referrerId: FX.customerActive, refereeId: NEW, beneficiaryId: FX.customerActive, amount: 25000 } });
    const res = await call(referralApi.GET, '/api/client/referral', { token: await clientToken() });
    expect(res.status).toBe(200);
    expect(res.json.rewards[0].referee).toEqual({ id: NEW, name: 'Teman Baru' });
    expect(res.text).not.toContain('081299998888');
  });
});
