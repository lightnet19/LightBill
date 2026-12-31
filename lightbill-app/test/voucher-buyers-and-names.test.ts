/**
 * Voucher buyers are not subscribers in the figures, customers read their own
 * ISP's name, and nobody is told to transfer to an account the ISP never gave.
 */
import { readFileSync } from 'fs';
import { describe, it, expect, beforeEach, afterAll } from 'vitest';
import prisma from '@/lib/prisma';
import { signToken } from '@/lib/jwt';
import { signClientToken } from '@/lib/auth-client';
import { billReply, payReply } from '@/lib/bot-billing';
import { speedLabel } from '@/lib/rate-limit-format';
import { call } from './helpers/request';
import * as dashboard from '@/app/api/dashboard/route';
import * as daily from '@/app/api/finance/report/daily/route';
import * as tenantApi from '@/app/api/tenant/route';
import * as portal from '@/app/api/client/dashboard/route';

const T = 'tenant-names';
const token = (role: string) => signToken({ id: `${T}-${role}`, username: role, role, tenantId: T, type: 'staff' }, '1h');
async function wipe() {
  await prisma.invoice.deleteMany({ where: { tenantId: T } });
  await prisma.customer.deleteMany({ where: { tenantId: T } });
  await prisma.tenant.deleteMany({ where: { id: T } });
}
const customer = (id: string, pppoeUser: string) => prisma.customer.create({ data: { id, tenantId: T, routerId: `${T}-r`, packageId: `${T}-p`, name: id, status: 'active', pppoeUser } });
const bill = (customerId: string, notes?: string) => prisma.invoice.create({ data: { tenantId: T, customerId, period: '2035-01', amount: 5000, totalAmount: 5000, status: 'terbit', dueDate: new Date('2035-01-10'), notes } });

beforeEach(async () => {
  await wipe();
  await prisma.tenant.create({ data: { id: T, name: 'Desa Net', slug: T } });
  for (const role of ['owner', 'admin']) await prisma.staff.create({ data: { id: `${T}-${role}`, tenantId: T, name: role, username: `${T}-${role}`, passwordHash: 'x', role } });
  await prisma.router.create({ data: { id: `${T}-r`, tenantId: T, name: 'R', host: '192.0.2.90', username: 'a', password: 'b' } });
  await prisma.package.create({ data: { id: `${T}-p`, tenantId: T, name: 'P', price: 1, speed: '20M/20M', profileName: 'p' } });
  await customer(`${T}-c`, 'names-user');
  await customer(`${T}-h`, 'hotspot-62812000111');
  await bill(`${T}-c`);
  await bill(`${T}-h`, 'HOTSPOT_VOUCHER:x:62812000111:y');
});
afterAll(wipe);

describe('voucher buyers', () => {
  it('are not counted as customers, nor their abandoned orders as arrears', async () => {
    const { kpi, customersByPackage } = (await call(dashboard.GET, '/x', { token: await token('owner') })).json;
    expect(kpi).toMatchObject({ totalCustomers: 1, activeCustomers: 1, nonaktifCustomers: 0, unpaidInvoices: 1, tunggakan: 5000 });
    expect(customersByPackage).toEqual([{ packageName: 'P', count: 1 }]);
    expect((await call(daily.GET, '/x', { token: await token('owner') })).json.summary.newCustomersCount).toBe(1);
  });
});

describe('messages to customers', () => {
  it('carry the name of their ISP and its own account number', async () => {
    const c = { id: `${T}-c`, name: 'Budi', tenantId: T };
    expect(await billReply(c)).toContain('INFO TAGIHAN DESA NET');
    expect(await payReply(c, 'whatsapp')).not.toMatch(/light\.bill|Rekening transfer/i);
    await prisma.tenant.update({ where: { id: T }, data: { manualTransferInfo: 'Bank Desa 123\na.n. Desa Net' } });
    expect(await payReply(c, 'whatsapp')).toContain('Bank Desa 123');
  });
  it('show a speed with one unit', () => {
    expect([speedLabel('20M/20M'), speedLabel('20'), speedLabel(null)]).toEqual(['20M/20M', '20 Mbps', '-']);
  });
});

describe('the account for manual transfers', () => {
  const save = async (role: string, manualTransferInfo: string) => call(tenantApi.PUT, '/x', { method: 'PUT', token: await token(role), body: { manualTransferInfo } });
  it('is set by the owner only and shown in the portal', async () => {
    expect((await save('admin', 'Bank Admin 9')).status).toBe(403);
    expect((await save('owner', ' Bank Desa 123 ')).status).toBe(200);
    expect((await save('admin', 'Bank Desa 123')).status).toBe(200); // unchanged: the form sends it back
    const res = await call(portal.GET, '/x', { token: await signClientToken(`${T}-c`, T) });
    expect(res.json.customer.tenant.manualTransferInfo).toBe('Bank Desa 123');
  });
  it('is never a sample number written in the page', () => {
    expect(readFileSync('src/app/client/dashboard/page.tsx', 'utf8')).not.toMatch(/\d{3}-\d{2}-\d{5,}|08123456789/);
  });
});
