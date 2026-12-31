/** ONT history and registration, outage notices, and bills with an open payment. */
import { describe, it, expect, beforeEach, afterAll, vi } from 'vitest';

const olt = vi.hoisted(() => ({ deleted: [] as string[], failAfterAdd: false, unreachable: false }));
vi.mock('@/lib/olt/OltClientFactory', () => ({
  getOltClient: () => ({
    connect: async () => { if (olt.unreachable) throw new Error('tidak terjangkau'); },
    disconnect: async () => {},
    registerOnt: async (_p: unknown, onAdded?: () => void) => {
      if (!olt.failAfterAdd) throw new Error('ditolak');
      onAdded?.();
      throw new Error('VLAN ditolak');
    },
    deleteOnt: async (port: string, id: number) => { olt.deleted.push(`${port}:${id}`); },
  }),
}));

import prisma from '@/lib/prisma';
import { signToken } from '@/lib/jwt';
import { noticeMessage, noticeRecipients } from '@/lib/incident-notices';
import { suggestIncidents } from '@/lib/network-incidents';
import { call } from './helpers/request';
import * as history from '@/app/api/olt/[oltId]/ont/[ontId]/history/route';
import * as onts from '@/app/api/olt/[oltId]/ont/route';
import * as ontApi from '@/app/api/olt/[oltId]/ont/[ontId]/route';
import * as invoices from '@/app/api/invoices/route';

const T = 'tenant-olt-fix';
const token = () => signToken({ id: `${T}-s`, username: 's', role: 'owner', tenantId: T, type: 'staff' }, '1h');

async function wipe() {
  const where = { tenantId: T };
  await prisma.invoice.deleteMany({ where });
  await prisma.oltDevice.deleteMany({ where });
  await prisma.activityLog.deleteMany({ where });
  await prisma.customer.deleteMany({ where });
  await prisma.staff.deleteMany({ where });
  await prisma.package.deleteMany({ where });
  await prisma.router.deleteMany({ where });
}
beforeEach(async () => {
  await wipe();
  olt.deleted = [];
  olt.unreachable = false;
  await prisma.tenant.upsert({ where: { id: T }, update: {}, create: { id: T, name: 'ISP', slug: T } });
  await prisma.staff.create({ data: { id: `${T}-s`, tenantId: T, name: 'S', username: `${T}-s`, passwordHash: 'x', role: 'owner' } });
  await prisma.router.create({ data: { id: `${T}-r`, tenantId: T, name: 'R', host: '192.0.2.90', username: 'a', password: 'b', isOnline: false, lastCheck: new Date() } });
  await prisma.package.create({ data: { id: `${T}-p`, tenantId: T, name: 'P', price: 1, speed: '10M', profileName: 'p' } });
  await prisma.oltDevice.create({ data: { id: `${T}-o`, tenantId: T, name: 'O', vendor: 'zte', host: '192.0.2.91', username: 'u', password: 'p' } });
  for (const [id, user] of [['sub', 'budi'], ['voucher', 'hotspot-628111222333']]) {
    await prisma.customer.create({ data: { id: `${T}-${id}`, tenantId: T, routerId: `${T}-r`, packageId: `${T}-p`, name: id, phone: id === 'sub' ? '081299990001' : '081299990002', pppoeUser: user, status: 'active' } });
  }
});
afterAll(wipe);

describe('ONT', () => {
  it('shows the latest readings, oldest first', async () => {
    await prisma.ontDevice.create({ data: { id: `${T}-ont`, oltId: `${T}-o`, ponPort: '1/1/1', onuId: 1 } });
    const start = Date.now() - 130 * 60_000;
    await prisma.ontStatusHistory.createMany({ data: Array.from({ length: 130 }, (_, i) => ({ tenantId: T, ontId: `${T}-ont`, oltId: `${T}-o`, status: 'online', rxPower: -i, recordedAt: new Date(start + i * 60_000) })) });
    const r = await call(history.GET, '/api/olt/x/ont/y/history', { token: await token(), params: { oltId: `${T}-o`, ontId: `${T}-ont` } });
    const rx = r.json.history.map((h: { rxPower: number }) => h.rxPower);
    expect([rx.length, rx[0], rx[99]]).toEqual([100, -30, -129]);
  });

  it('can be removed from the records when its OLT is gone, but only on request', async () => {
    await prisma.ontDevice.create({ data: { id: `${T}-ont`, oltId: `${T}-o`, customerId: `${T}-sub`, ponPort: '1/1/1', onuId: 1 } });
    const remove = async (query = '') => call(ontApi.DELETE, `/api/olt/x/ont/y${query}`, { method: 'DELETE', token: await token(), params: { oltId: `${T}-o`, ontId: `${T}-ont` } });
    olt.unreachable = true;
    const refused = await remove();
    expect([refused.status, refused.json.canRemoveRecord]).toEqual([502, true]);
    expect(await prisma.ontDevice.count({ where: { id: `${T}-ont` } })).toBe(1);
    expect((await remove('?recordOnly=1')).status).toBe(200);
    expect(await prisma.ontDevice.count({ where: { id: `${T}-ont` } })).toBe(0);
    expect(olt.deleted).toEqual([]);
  });

  it('takes a half registered ONT off the OLT, but not one the OLT refused', async () => {
    const register = async () => call(onts.POST, '/api/olt/x/ont', {
      token: await token(), params: { oltId: `${T}-o` },
      body: { sn: 'ZTEGC1234567', ponPort: '1/1/1', onuId: 9, onuType: 'F609', vlan: 100 },
    });
    olt.failAfterAdd = false;
    expect((await register()).status).toBe(500);
    expect(olt.deleted).toEqual([]);
    olt.failAfterAdd = true;
    expect((await register()).status).toBe(500);
    expect(olt.deleted).toEqual(['1/1/1:9']);
    expect(await prisma.ontDevice.count({ where: { oltId: `${T}-o` } })).toBe(0);
  });
});

describe('outages', () => {
  it('leaves voucher buyers out of the count and the notice', async () => {
    const { recipients } = await noticeRecipients(T, { scope: 'router', routerId: `${T}-r`, odcId: null, odpId: null });
    expect(recipients.map((r) => r.customerId)).toEqual([`${T}-sub`]);
    expect((await suggestIncidents(T))[0]).toMatchObject({ scope: 'router', affected: 1 });
  });

  it('does not announce an estimate that has passed', () => {
    const say = (ms: number) => noticeMessage('start', { isp: 'ISP', timezone: 'Asia/Jakarta', customerName: 'Budi', title: 'Kabel putus', estimatedEnd: new Date(Date.now() + ms) });
    expect(say(-3_600_000)).toContain('belum dapat kami pastikan');
    expect(say(3_600_000)).toContain('Perkiraan selesai: ');
  });
});

it('keeps a bill while its online payment can still be paid', async () => {
  const inv = await prisma.invoice.create({ data: { tenantId: T, customerId: `${T}-sub`, period: '2031-01', amount: 1000, totalAmount: 1000, status: 'terbit', dueDate: new Date('2031-01-10') } });
  await prisma.paymentTransaction.create({ data: { tenantId: T, invoiceId: inv.id, gateway: 'midtrans', externalRef: `${T}-1`, amount: 1000, totalPaid: 1000 } });
  const remove = async () => (await call(invoices.DELETE, '/api/invoices', { method: 'DELETE', token: await token(), body: { id: inv.id } })).status;
  expect(await remove()).toBe(409);
  expect(await prisma.paymentTransaction.count({ where: { invoiceId: inv.id } })).toBe(1);
  await prisma.paymentTransaction.updateMany({ where: { invoiceId: inv.id }, data: { createdAt: new Date(Date.now() - 25 * 3_600_000) } });
  expect(await remove()).toBe(200);
});
