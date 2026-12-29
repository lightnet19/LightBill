/** What a backup exports, a restore brings back: column by column. */
import { describe, it, expect, afterAll } from 'vitest';
import prisma from '@/lib/prisma';
import { signToken } from '@/lib/jwt';
import * as exportRoute from '@/app/api/backup/export/route';
import * as restore from '@/app/api/backup/restore/route';
import { NextRequest } from 'next/server';
import { encrypt } from '@/lib/crypto';

const T = 'zzrt';
const nasty = ['=1+1', '+62 812', '-5', '@x', "'quoted", '"dq", comma', 'line1\nline2', '  spaced  ', '\ttab', '0', 'true', 'null', 'é ☃'];

async function wipe() {
  const where = { tenantId: T };
  for (const m of [prisma.activityLog, prisma.backupLog, prisma.invoice, prisma.expense, prisma.customer, prisma.package, prisma.router, prisma.staff] as { deleteMany: (a: unknown) => Promise<unknown> }[]) await m.deleteMany({ where });
  await prisma.tenant.deleteMany({ where: { id: T } });
}
afterAll(wipe);

describe('a backup restored over itself or after a reset', () => {
  it('brings every exported column back', async () => {
  await wipe();
  await prisma.tenant.create({ data: { id: T, name: 'RT', slug: T } });
  await prisma.staff.create({ data: { id: `${T}-o`, tenantId: T, name: 'o', username: `${T}-o`, passwordHash: 'x', role: 'owner' } });
  const d = new Date('2026-05-05T05:05:05.000Z');
  await prisma.router.create({ data: { id: `${T}-r`, tenantId: T, name: nasty[0], host: '192.0.2.5', port: 8728, username: nasty[3], password: encrypt('p'), publicPort: 0, notes: nasty[6], location: nasty[7], authMode: 'radius', radiusSecret: nasty[1], nasIpAddress: '192.0.2.5', coaPort: 1700, isOnline: true, lastCheck: d, syncToken: 'tok' } });
  await prisma.package.create({ data: { id: `${T}-p`, tenantId: T, name: nasty[1], speed: '1M', price: 0, profileName: nasty[2], validDays: 1, sharedUsers: 3, fupLimit: 0, macLock: true, isActive: false, description: nasty[5], type: 'hotspot' } });
  let i = 0;
  for (const v of nasty) {
    await prisma.customer.create({ data: { id: `${T}-c${i}`, tenantId: T, routerId: `${T}-r`, packageId: `${T}-p`, name: v, address: v, notes: v, phone: v, pppoeUser: `${T}-u${i}`, pppoePass: encrypt(v), lat: 0, lng: -0.5, attenuation: 0, status: 'isolir', routerSyncPending: 'isolir', clientTokenVersion: 4, billingDayFixed: 28, installDate: d, activatedAt: d, createdAt: d, updatedAt: d, gracePeriodUntil: d, gracePeriodReason: v, idNumber: v, email: v, suspendType: 'sementara', suspensions: '[{"from":"2026-01-01"}]', ...(i ? { referredById: `${T}-c0` } : { referralCode: `${T}REF` }) } });
    await prisma.invoice.create({ data: { id: `${T}-i${i}`, tenantId: T, customerId: `${T}-c${i}`, period: '2026-05', periodKey: '2026-05', amount: 0, baseAmount: 0, taxRate: 0, taxAmount: 0, adminFee: 0, totalAmount: 0, prorataFactor: 0, discountAmount: 0, paidAmount: 0, status: 'lunas', dueDate: d, paidDate: d, notes: v, method: v, createdAt: d, updatedAt: d } });
    await prisma.expense.create({ data: { id: `${T}-e${i}`, tenantId: T, category: v, amount: 0, description: v, date: d, createdAt: d, updatedAt: d } });
    i++;
  }
  const snap = async () => Object.fromEntries((await Promise.all((['router', 'package', 'customer', 'invoice', 'expense'] as const).map(async (m) => (await (prisma[m] as never as { findMany: (a: unknown) => Promise<Record<string, unknown>[]> }).findMany({ where: { tenantId: T }, orderBy: { id: 'asc' } })).map((r) => [`${m}:${r.id}`, r])))).flat());
  const before = await snap();
  const token = await signToken({ id: `${T}-o`, username: `${T}-o`, role: 'owner', tenantId: T, tenantSlug: T, type: 'staff', ver: 0 }, '1h');
  const res = await exportRoute.POST(new NextRequest('http://x/x', { method: 'POST', headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' }, body: JSON.stringify({ modules: ['routers', 'packages', 'customers', 'invoices', 'expenses'] }) }));
  const zip = Buffer.from(await res.arrayBuffer());
  for (const mode of ['overwrite', 'reset']) {
    const f = new FormData();
    f.set('file', new File([new Uint8Array(zip)], 'b.zip')); f.set('mode', mode); f.set('confirm', T);
    const r = await restore.POST(new NextRequest('http://x/x', { method: 'POST', headers: { authorization: `Bearer ${token}` }, body: f }));
    expect([mode, r.status]).toEqual([mode, 200]);
    const after = await snap();
    for (const [k, row] of Object.entries(before)) {
      // updatedAt moves when the referral links are written back.
      const same = (r: object | undefined) => r && { ...r, updatedAt: undefined };
      expect(`${mode} ${k} ${JSON.stringify(same(after[k] as object))}`).toBe(`${mode} ${k} ${JSON.stringify(same(row as object))}`);
    }
  }
  // What happened after the file was made outlives an overwrite with it.
  await prisma.customer.update({ where: { id: `${T}-c0` }, data: { routerSyncPending: 'full', clientTokenVersion: 9 } });
  const f = new FormData();
  f.set('file', new File([new Uint8Array(zip)], 'b.zip')); f.set('mode', 'overwrite');
  expect((await restore.POST(new NextRequest('http://x/x', { method: 'POST', headers: { authorization: `Bearer ${token}` }, body: f }))).status).toBe(200);
  expect(await prisma.customer.findUnique({ where: { id: `${T}-c0` }, select: { routerSyncPending: true, clientTokenVersion: true } })).toEqual({ routerSyncPending: 'full', clientTokenVersion: 9 });
  }, 120_000);
});
