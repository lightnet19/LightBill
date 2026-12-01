import { describe, it, expect, beforeAll, afterEach } from 'vitest';
import prisma from '@/lib/prisma';
import { call } from '../helpers/request';
import { FX } from '../setup/fixtures';
import { generatePppoeCredentials } from '@/lib/pppoe-generator';
import * as radiusAuth from '@/app/api/radius/auth/route';
import * as radiusAcct from '@/app/api/radius/acct/route';

const NAS = '192.0.2.77';
const SECRET = 'radius-api-secret';
const basic = (pw: string) => 'Basic ' + Buffer.from(`radius:${pw}`).toString('base64');

beforeAll(async () => {
  await prisma.router.update({ where: { id: FX.routerId }, data: { authMode: 'radius', nasIpAddress: NAS } });
  const batch = await prisma.voucherBatch.create({
    data: { tenantId: FX.tenantId, routerId: FX.routerId, packageId: FX.hotspotPackageId, name: 'R', profileName: 'hs', price: 5000, qty: 1 },
  });
  await prisma.voucher.create({ data: { tenantId: FX.tenantId, batchId: batch.id, username: 'VC-RACE', password: 'VC-RACE', status: 'active' } });
});
afterEach(() => {
  delete process.env.RADIUS_API_SECRET;
  delete process.env.RADIUS_AUTH_ENFORCE;
  delete process.env.RADIUS_ALLOWED_IPS;
});

const auth = (body: Record<string, unknown>, headers: Record<string, string> = {}) =>
  call(radiusAuth.POST, '/api/radius/auth', { body, headers });
const asProd = async <T>(fn: () => Promise<T>) => {
  const prev = process.env.NODE_ENV;
  (process.env as Record<string, string | undefined>).NODE_ENV = 'production';
  try { return await fn(); } finally { (process.env as Record<string, string | undefined>).NODE_ENV = prev; }
};

describe('SEC-C07 RADIUS endpoint authentication', () => {
  const ok = { 'User-Name': FX.customerPppoe, 'User-Password': 'pppoe-secret', 'NAS-IP-Address': NAS };

  it('refuses requests in production when no secret is configured', async () => {
    expect((await asProd(() => auth(ok))).status).toBe(401);
  });
  it('requires the configured Basic credentials', async () => {
    process.env.RADIUS_API_SECRET = SECRET;
    expect((await auth(ok)).status).toBe(401);
    expect((await auth(ok, { authorization: basic('wrong') })).status).toBe(401);
    expect((await auth(ok, { authorization: basic(SECRET) })).status).toBe(200);
  });
  it('honours the transition flag', async () => {
    process.env.RADIUS_API_SECRET = SECRET;
    process.env.RADIUS_AUTH_ENFORCE = 'false';
    expect((await auth(ok)).status).toBe(200);
  });
  it('enforces the source IP allowlist', async () => {
    process.env.RADIUS_API_SECRET = SECRET;
    process.env.RADIUS_ALLOWED_IPS = '198.51.100.10';
    expect((await auth(ok, { authorization: basic(SECRET), 'x-forwarded-for': '203.0.113.5' })).status).toBe(403);
    expect((await auth(ok, { authorization: basic(SECRET), 'x-forwarded-for': '198.51.100.10' })).status).toBe(200);
  });
});

describe('SEC-C07 RADIUS responses', () => {
  const h = () => ({ authorization: basic(SECRET) });
  beforeAll(() => { process.env.RADIUS_API_SECRET = SECRET; });

  it('gives the same answer for unknown users and wrong passwords', async () => {
    process.env.RADIUS_API_SECRET = SECRET;
    const unknown = await auth({ 'User-Name': 'nobody', 'User-Password': 'x', 'NAS-IP-Address': NAS }, h());
    const wrong = await auth({ 'User-Name': FX.customerPppoe, 'User-Password': 'x', 'NAS-IP-Address': NAS }, h());
    expect(unknown.status).toBe(401);
    expect(wrong.status).toBe(401);
    expect(unknown.json).toEqual(wrong.json);
  });
  it('accepts the rlm_rest JSON attribute format', async () => {
    process.env.RADIUS_API_SECRET = SECRET;
    const r = await auth({
      'User-Name': { type: 'string', value: [FX.customerPppoe] },
      'User-Password': { type: 'string', value: ['pppoe-secret'] },
      'NAS-IP-Address': { type: 'ipaddr', value: [NAS] },
    }, h());
    expect(r.status).toBe(200);
  });
  it('activates a voucher for only one device under concurrency', async () => {
    process.env.RADIUS_API_SECRET = SECRET;
    const results = await Promise.all(['AA:BB:CC:00:00:01', 'AA:BB:CC:00:00:02', 'AA:BB:CC:00:00:03'].map((mac) =>
      auth({ 'User-Name': 'VC-RACE', 'User-Password': 'VC-RACE', 'NAS-IP-Address': NAS, 'Calling-Station-Id': mac }, h())));
    expect(results.filter((r) => r.status === 200).length).toBe(1);
  });
  it('accounting cannot update another customer\'s session', async () => {
    process.env.RADIUS_API_SECRET = SECRET;
    const acct = (user: string, type: string, bytes: string) => call(radiusAcct.POST, '/api/radius/acct', {
      headers: h(),
      body: { 'User-Name': user, 'Acct-Session-Id': 'SESS-1', 'Acct-Status-Type': type, 'NAS-IP-Address': NAS, 'Acct-Input-Octets': bytes },
    });
    expect((await acct(FX.customerPppoe, 'Start', '0')).status).toBe(200);
    expect((await acct('pppoe-isolir', 'Interim-Update', '999999999999')).status).toBe(409);
    expect((await acct(FX.customerPppoe, 'Interim-Update', '-5')).status).toBe(400);
  });
});

describe('SEC-C07 PPPoE credentials', () => {
  it('generates a random password different from the username', () => {
    const a = generatePppoeCredentials('Ibu Siti', '3201234567890001');
    const b = generatePppoeCredentials('Ibu Siti', '3201234567890001');
    expect(a.username).toBe('ibusiti23456789');
    expect(a.password).not.toBe(a.username);
    expect(a.password).toMatch(/^[a-z2-9]{10}$/);
    expect(a.password).not.toBe(b.password);
  });
});
