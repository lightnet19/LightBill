import { describe, it, expect, beforeAll, afterAll, afterEach, vi } from 'vitest';
import prisma from '@/lib/prisma';
import { call } from '../helpers/request';
import { FX } from '../setup/fixtures';
import * as checkout from '@/app/api/payment/hotspot/checkout/route';
import * as status from '@/app/api/payment/hotspot/status/route';

beforeAll(async () => {
  await prisma.tenant.create({ data: { id: 'tenant-other', name: 'Other ISP', slug: 'other-isp' } });
  await prisma.router.create({ data: { id: 'router-other', tenantId: 'tenant-other', name: 'Foreign', host: '198.51.100.9', username: 'u', password: 'p' } });
  await prisma.tenant.update({ where: { id: FX.tenantId }, data: { paymentGateway: 'midtrans', midtransServerKey: 'mk' } });
});
afterAll(async () => {
  await prisma.tenant.update({ where: { id: FX.tenantId }, data: { paymentGateway: 'none' } });
});
afterEach(() => vi.unstubAllGlobals());

describe('P2-8 hotspot checkout', () => {
  const buy = (routerId?: string) => call(checkout.POST, '/api/payment/hotspot/checkout', {
    headers: { 'x-forwarded-for': '192.0.2.150' },
    body: { tenantId: FX.tenantId, phone: '0812-3450-0099', packageId: FX.hotspotPackageId, routerId },
  });

  it('rejects a router of another ISP', async () => {
    expect((await buy('router-other')).status).toBe(400);
  });

  it('uses an unguessable order id and validated purchase fields', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ token: 'snap-token-1234567890', redirect_url: 'https://x' }))));
    expect((await buy(FX.routerId)).status).toBe(200);
    const inv = await prisma.invoice.findFirst({ where: { paymentToken: 'snap-token-1234567890' } });
    expect(inv?.externalId).toMatch(/^HOT-[0-9a-f-]{36}$/);
    expect(inv?.notes).toBe(`HOTSPOT_VOUCHER:${FX.hotspotPackageId}:081234500099:${FX.routerId}`);
  });
});

describe('P2-8 hotspot voucher status', () => {
  it('rejects short or guessable tokens without querying', async () => {
    const r = await call(status.GET, '/api/payment/hotspot/status?token=HOT-1', { headers: { 'x-forwarded-for': '192.0.2.151' } });
    expect(r.status).toBe(400);
  });
  it('is rate limited per client', async () => {
    let last = 0;
    for (let i = 0; i < 61; i++) {
      last = (await call(status.GET, '/api/payment/hotspot/status?token=x', { headers: { 'x-forwarded-for': '192.0.2.152' } })).status;
    }
    expect(last).toBe(429);
  });
});
