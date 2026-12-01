import { describe, it, expect } from 'vitest';
import { call } from '../helpers/request';
import { staffToken } from '../helpers/auth';
import { TEST_TENANT_SLUG } from '../setup/constants';
import * as packagesApi from '@/app/api/payment/hotspot/packages/route';
import * as routersApi from '@/app/api/routers/route';
import * as subscriptionApi from '@/app/api/tenant/subscription/route';

describe('UI audit fixes', () => {
  it('public hotspot packages expose only buyer-facing fields', async () => {
    const r = await call(packagesApi.GET, `/api/payment/hotspot/packages?tenant=${TEST_TENANT_SLUG}`);
    expect(r.status).toBe(200);
    expect(r.json.packages.length).toBeGreaterThan(0);
    expect(Object.keys(r.json.packages[0]).sort()).toEqual(['description', 'id', 'name', 'price', 'speed', 'validDays']);
    expect(r.json.tenant).toEqual(expect.objectContaining({ name: expect.any(String) }));
    expect((await call(packagesApi.GET, '/api/payment/hotspot/packages?tenant=nope')).status).toBe(404);
  });

  it('kasir gets router names only, never device fields', async () => {
    const r = await call(routersApi.GET, '/api/routers', { token: await staffToken('kasir') });
    expect(r.status).toBe(200);
    for (const row of r.json) expect(Object.keys(row).sort()).toEqual(['authMode', 'id', 'name']);
  });

  it('subscription info gives every staff role the active gateway name and letterhead', async () => {
    const r = await call(subscriptionApi.GET, '/api/tenant/subscription', { token: await staffToken('teknisi') });
    expect(r.status).toBe(200);
    expect(typeof r.json.paymentGateway).toBe('string');
    expect(r.json.tenant.name).toBeTruthy();
    expect(JSON.stringify(r.json)).not.toMatch(/ServerKey|ApiKey|PrivateKey/i);
  });
});
