import { describe, it, expect, beforeAll } from 'vitest';
import prisma from '@/lib/prisma';
import { call } from '../helpers/request';
import { staffToken } from '../helpers/auth';
import { FX } from '../setup/fixtures';
import * as purchase from '@/app/api/reseller/purchase-voucher/route';
import * as hotspot from '@/app/api/hotspot/route';

let reseller: string;
beforeAll(async () => {
  reseller = await staffToken('reseller');
  // Other suites (backup reset) may recreate the reseller account; re-link it.
  await prisma.mitra.update({ where: { id: FX.mitraId }, data: { staffId: FX.staffId('reseller') } });
});

const buy = (body: Record<string, unknown>) =>
  call(purchase.POST, '/api/reseller/purchase-voucher', {
    token: reseller,
    body: { routerId: FX.routerId, packageId: FX.hotspotPackageId, name: 'Batch', qty: 1, ...body },
  });

describe('SEC-H07 reseller balance', () => {
  it('concurrent purchases never overdraw the balance', async () => {
    // Package 5000, commission 10% -> 4500 per voucher. Balance for exactly 3.
    await prisma.mitra.update({ where: { id: FX.mitraId }, data: { balance: 13500 } });
    const results = await Promise.all(Array.from({ length: 10 }, () => buy({})));
    const ok = results.filter((r) => r.status === 200).length;
    expect(ok).toBe(3);
    const mitra = await prisma.mitra.findUnique({ where: { id: FX.mitraId } });
    expect(mitra?.balance).toBe(0);
    expect(await prisma.voucherBatch.count({ where: { mitraId: FX.mitraId } })).toBe(3);
  });

  it.each([
    [{ qty: 0 }], [{ qty: 501 }], [{ qty: 1.5 }], [{ qty: '1e3' }],
    [{ userLength: 2 }], [{ userLength: 40 }],
    [{ prefix: 'x" /system reset' }],
    [{ qty: 500, userLength: 4, charType: 'num' }],
  ])('rejects unsafe options %j', async (opts) => {
    await prisma.mitra.update({ where: { id: FX.mitraId }, data: { balance: 10_000_000 } });
    expect((await buy(opts)).status).toBe(400);
  });

  it('staff voucher generation validates the same options', async () => {
    const admin = await staffToken('admin');
    const r = await call(hotspot.POST, '/api/hotspot', {
      token: admin,
      body: { routerId: FX.routerId, name: 'X', profileName: 'hs', qty: 200, userLength: 4, charType: 'num' },
    });
    expect(r.status).toBe(400);
  });
});
