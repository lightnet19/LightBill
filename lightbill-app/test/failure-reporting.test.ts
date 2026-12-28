/**
 * Actions that reported success although nothing happened, links and files
 * that reached people in an unsafe form, and writes without a limit.
 */
import { describe, it, expect, vi, beforeEach, afterEach, afterAll } from 'vitest';
import AdmZip from 'adm-zip';
import prisma from '@/lib/prisma';
import { call } from './helpers/request';
import { staffToken, clientToken } from './helpers/auth';
import { FX } from './setup/fixtures';
import { TEST_TENANT_SLUG } from './setup/constants';
import * as radius from '@/app/api/radius/sessions/route';
import * as register from '@/app/api/public/[tenantSlug]/register/route';
import * as clientChat from '@/app/api/client/chat/route';
import * as deposit from '@/app/api/reseller/deposit/route';
import * as handover from '@/app/api/inventory/movement/handover-confirm/route';
import * as exportApi from '@/app/api/backup/export/route';
import * as restoreApi from '@/app/api/backup/restore/route';
import { sendDirectNotification } from '@/lib/notification-service';

const router = vi.hoisted(() => ({ pppoe: true, hotspot: true, speed: true }));
vi.mock('@/lib/mikrotik', async (orig) => ({
  ...(await orig<typeof import('@/lib/mikrotik')>()),
  getRouterClient: () => ({
    removePPPoEActiveConnection: async () => router.pppoe,
    removeHotspotActiveConnection: async () => router.hotspot,
    changeSimpleQueueSpeed: async () => router.speed,
  }),
}));
vi.mock('@/lib/notification-service', async (orig) => ({
  ...(await orig<typeof import('@/lib/notification-service')>()),
  sendDirectNotification: vi.fn(async () => ({ success: true, channelUsed: 'whatsapp' })),
}));

const C = 'cust-fail';
const SESSION = 'sess-fail-1';

beforeEach(async () => {
  Object.assign(router, { pppoe: true, hotspot: true, speed: true });
  vi.mocked(sendDirectNotification).mockClear();
  await prisma.customer.upsert({
    where: { id: C }, update: { name: 'Pelanggan Gagal', address: 'x' },
    create: { id: C, tenantId: FX.tenantId, routerId: FX.routerId, packageId: FX.packageId, name: 'Pelanggan Gagal', phone: '081266660077', address: 'x', status: 'active', pppoeUser: 'gagal01' },
  });
});
afterEach(() => vi.unstubAllEnvs());
afterAll(async () => {
  await prisma.radiusSession.deleteMany({ where: { sessionId: SESSION } });
  await prisma.customer.deleteMany({ where: { id: C } });
});

describe('RADIUS session actions report what the router did', () => {
  beforeEach(async () => {
    await prisma.package.update({ where: { id: FX.packageId }, data: { fupRateLimit: '1M/1M' } });
    await prisma.radiusSession.deleteMany({ where: { sessionId: SESSION } });
    await prisma.radiusSession.create({
      data: { tenantId: FX.tenantId, customerId: C, routerId: FX.routerId, sessionId: SESSION, status: 'active', startTime: new Date() },
    });
  });
  const act = async (action: string) =>
    call(radius.POST, '/api/radius/sessions', { method: 'POST', token: await staffToken('owner'), body: { action, sessionId: SESSION } });
  const session = () => prisma.radiusSession.findUniqueOrThrow({ where: { sessionId: SESSION } });

  it('keeps the session open when the router did not disconnect it', async () => {
    router.pppoe = false;
    expect((await act('kick')).status).toBe(502);
    expect((await session()).status).toBe('active');
  });

  it('closes it when the PPPoE list was handled, whatever the hotspot list says', async () => {
    router.hotspot = false;
    expect((await act('kick')).status).toBe(200);
    expect((await session()).status).toBe('closed');
  });

  it('does not record FUP as applied when neither way worked', async () => {
    Object.assign(router, { speed: false, pppoe: false });
    expect((await act('enforce-fup')).status).toBe(502);
    expect((await session()).isFupEnforced).toBe(false);
    router.pppoe = true; // the disconnect fallback works
    expect((await act('enforce-fup')).status).toBe(200);
    expect((await session()).isFupEnforced).toBe(true);
  });
});

describe('registration notice to the admin', () => {
  it('links to the configured address, not to localhost or the request host', async () => {
    vi.stubEnv('NEXTAUTH_URL', 'https://billing.contoh.id');
    vi.stubEnv('NEXT_PUBLIC_APP_URL', '');
    await prisma.tenant.update({ where: { id: FX.tenantId }, data: { phone: '081200000001' } });
    const res = await call(register.POST, `/api/public/${TEST_TENANT_SLUG}/register`, {
      method: 'POST', params: { tenantSlug: TEST_TENANT_SLUG }, headers: { host: 'jahat.example' },
      body: { nameKtp: 'Calon Pelanggan', nickname: 'calonlink', phone: '081266661234', address: 'Jalan Uji 1', idNumber: '3509123412341299', packageId: FX.packageId },
    });
    expect(res.status).toBe(201);
    const text = vi.mocked(sendDirectNotification).mock.calls[0][2].text;
    expect(text).toContain('https://billing.contoh.id/dashboard/registrasi');
    await prisma.customerRegistration.delete({ where: { id: res.json.registrationId } });
  });
});

describe('writes that send or store on every call are limited', () => {
  it('stops a flood of portal chat messages', async () => {
    const token = await clientToken(C);
    const send = () => call(clientChat.POST, '/api/client/chat', { method: 'POST', token, body: { content: 'halo' } });
    const statuses = [];
    for (let i = 0; i < 21; i++) statuses.push((await send()).status);
    expect(statuses.slice(0, 20).every((s) => s === 200)).toBe(true);
    expect(statuses[20]).toBe(429);
    await prisma.chatConversation.deleteMany({ where: { customerId: C } });
  });

  it('stops repeated deposit confirmations', async () => {
    await prisma.mitra.update({ where: { id: FX.mitraId }, data: { staffId: FX.staffId('reseller') } });
    const token = await staffToken('reseller');
    const statuses = [];
    for (let i = 0; i < 6; i++) {
      statuses.push((await call(deposit.POST, '/api/reseller/deposit', { method: 'POST', token, body: { amount: 1000, senderBank: 'BCA', senderName: 'Uji' } })).status);
    }
    expect(statuses).toEqual([200, 200, 200, 200, 200, 429]);
    await prisma.mitraTransaction.deleteMany({ where: { mitraId: FX.mitraId, description: { contains: 'a/n Uji' } } });
  });
});

describe('inventory handover', () => {
  it('does not lend out a device that was returned meanwhile', async () => {
    const device = await prisma.deviceAsset.create({
      data: { tenantId: FX.tenantId, sn: 'SN-SERAH-1', brand: 'X', model: 'Y', category: 'ONT', status: 'AVAILABLE' },
    });
    // The confirmation read the device before the warehouse took it back.
    const spy = vi.spyOn(prisma.deviceAsset, 'findFirst').mockResolvedValueOnce({ ...device, status: 'PENDING_HANDOVER' });
    const res = await call(handover.POST, '/api/inventory/movement/handover-confirm', {
      method: 'POST', token: await staffToken('owner'), body: { deviceId: device.id },
    });
    spy.mockRestore();
    expect(res.status).toBe(409);
    expect((await prisma.deviceAsset.findUniqueOrThrow({ where: { id: device.id } })).status).toBe('AVAILABLE');
    await prisma.deviceAsset.delete({ where: { id: device.id } });
  });
});

describe('backup CSV opened in a spreadsheet', () => {
  it('neutralises a formula in a name and restores the name unchanged', async () => {
    const name = '=HYPERLINK("https://jahat.example","klik")';
    await prisma.customer.update({ where: { id: C }, data: { name } });
    const owner = await staffToken('owner');
    const res = await exportApi.POST(new Request('http://test.local/api/backup/export', {
      method: 'POST', headers: { authorization: `Bearer ${owner}`, 'content-type': 'application/json' },
      body: JSON.stringify({ modules: ['routers', 'packages', 'customers'] }),
    }));
    const buf = Buffer.from(await res.arrayBuffer());
    const csv = new AdmZip(buf).readAsText('customers.csv');
    expect(csv).toContain(`'=HYPERLINK`);

    await prisma.radiusSession.deleteMany({ where: { customerId: C } });
    await prisma.chatConversation.deleteMany({ where: { customerId: C } });
    await prisma.customer.delete({ where: { id: C } });
    const form = new FormData();
    form.set('file', new File([new Uint8Array(buf)], 'backup.zip'));
    form.set('mode', 'add');
    const restored = await call(restoreApi.POST, '/api/backup/restore', { method: 'POST', token: owner, form });
    expect(restored.status).toBe(200);
    expect((await prisma.customer.findUniqueOrThrow({ where: { id: C } })).name).toBe(name);
  });
});
