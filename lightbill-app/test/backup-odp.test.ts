/** ODC/ODP are not backed up: a restore must say so, and must not unmap what is mapped today. */
import { NextRequest } from 'next/server';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import prisma from '@/lib/prisma';
import { signToken } from '@/lib/jwt';
import { translate } from '@/lib/i18n';
import * as exportRoute from '@/app/api/backup/export/route';
import * as restoreRoute from '@/app/api/backup/restore/route';

const T = 'bo-isp';
const C = `${T}-c`;
const auth = async () => ({ authorization: `Bearer ${await signToken({ id: `${T}-owner`, username: `${T}-owner`, role: 'owner', tenantId: T, tenantSlug: T, type: 'staff', ver: 0 }, '1h')}` });

async function wipe() {
  const where = { tenantId: T };
  await prisma.activityLog.deleteMany({ where });
  await prisma.backupLog.deleteMany({ where });
  await prisma.customer.deleteMany({ where });
  await prisma.package.deleteMany({ where });
  await prisma.router.deleteMany({ where });
  await prisma.odp.deleteMany({ where });
  await prisma.staff.deleteMany({ where });
  await prisma.tenant.deleteMany({ where: { id: T } });
}

beforeEach(async () => {
  await wipe();
  await prisma.tenant.create({ data: { id: T, name: T, slug: T } });
  await prisma.staff.create({ data: { id: `${T}-owner`, tenantId: T, name: 'o', username: `${T}-owner`, passwordHash: 'x', role: 'owner' } });
  await prisma.router.create({ data: { id: `${T}-r`, tenantId: T, name: 'r', host: '10.0.0.1', username: 'a', password: 'b' } });
  await prisma.package.create({ data: { id: `${T}-p`, tenantId: T, name: 'p', speed: '10M/10M', price: 100000, profileName: 'p' } });
  await prisma.customer.create({ data: { id: C, tenantId: T, routerId: `${T}-r`, packageId: `${T}-p`, name: 'Budi', phone: '081200000001' } });
});

afterAll(wipe);

async function mapToOdp(id: string) {
  await prisma.odp.create({ data: { id: `${T}-${id}`, tenantId: T, name: id } });
  await prisma.customer.update({ where: { id: C }, data: { odpId: `${T}-${id}`, odpPort: 3 } });
  return `${T}-${id}`;
}

async function backup() {
  const res = await exportRoute.POST(new NextRequest('http://x/x', { method: 'POST', headers: { ...(await auth()), 'content-type': 'application/json' }, body: JSON.stringify({ modules: ['routers', 'packages', 'customers'] }) }));
  expect(res.status).toBe(200);
  return new Uint8Array(await res.arrayBuffer());
}

async function restore(zip: Uint8Array<ArrayBuffer>, mode: string) {
  const f = new FormData();
  f.set('file', new File([zip], 'b.zip'));
  f.set('mode', mode);
  const res = await restoreRoute.POST(new NextRequest('http://x/x', { method: 'POST', headers: await auth(), body: f }));
  const body = await res.json();
  expect(res.status, JSON.stringify(body)).toBe(200);
  return body as { errors: string[] };
}

const customer = () => prisma.customer.findUniqueOrThrow({ where: { id: C } });

describe('restore and the ODP mapping', () => {
  it('reports the customers whose ODP does not exist here', async () => {
    const odp = await mapToOdp('lama');
    const zip = await backup();
    await prisma.customer.delete({ where: { id: C } });
    await prisma.odp.delete({ where: { id: odp } });

    const { errors } = await restore(zip, 'add');

    expect((await customer()).odpId).toBeNull();
    expect(errors).toHaveLength(1);
    expect(errors[0]).toMatch(/^Pemetaan ODP 1 pelanggan/);
    expect(translate(errors[0], 'en')).toMatch(/^The ODP mapping of 1 customers/);
  });

  it('keeps the port a customer uses today when the old ODP is gone', async () => {
    const old = await mapToOdp('lama');
    const zip = await backup();
    const now = await mapToOdp('baru');
    await prisma.odp.delete({ where: { id: old } });

    const { errors } = await restore(zip, 'overwrite');

    expect(await customer()).toMatchObject({ odpId: now, odpPort: 3 });
    expect(errors).toHaveLength(1);
  });

  it('says nothing when the ODP is here', async () => {
    const odp = await mapToOdp('lama');
    const { errors } = await restore(await backup(), 'overwrite');
    expect((await customer()).odpId).toBe(odp);
    expect(errors).toEqual([]);
  });
});
