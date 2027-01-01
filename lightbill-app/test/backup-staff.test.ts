/**
 * A backup with the staff module always holds the owner, and restore refused
 * any file with an owner row: such a backup could not be restored at all.
 */
import { NextRequest } from 'next/server';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import prisma from '@/lib/prisma';
import { signToken } from '@/lib/jwt';
import * as exportRoute from '@/app/api/backup/export/route';
import * as restore from '@/app/api/backup/restore/route';

const T = 'bs-isp';
const token = (id: string, role: string) => signToken({ id, username: id, role, tenantId: T, tenantSlug: T, type: 'staff', ver: 0 }, '1h');
const person = (id: string, role: string) => prisma.staff.create({ data: { id, tenantId: T, name: id, username: id, passwordHash: 'x', role } });

async function wipe() {
  await prisma.activityLog.deleteMany({ where: { tenantId: T } });
  await prisma.staff.deleteMany({ where: { tenantId: T } });
  await prisma.tenant.deleteMany({ where: { id: T } });
}

async function backup(by: string, role: string) {
  const res = await exportRoute.POST(new NextRequest('http://x/x', { method: 'POST', headers: { authorization: `Bearer ${await token(by, role)}`, 'content-type': 'application/json' }, body: JSON.stringify({ modules: ['staff'] }) }));
  return new Uint8Array(await res.arrayBuffer());
}

async function load(zip: Uint8Array<ArrayBuffer>, mode: string, by: string, role: string) {
  const f = new FormData();
  f.set('file', new File([zip], 'b.zip'));
  f.set('mode', mode);
  f.set('confirm', T);
  const res = await restore.POST(new NextRequest('http://x/x', { method: 'POST', headers: { authorization: `Bearer ${await token(by, role)}` }, body: f }));
  return { status: res.status, body: await res.json() };
}

const roles = async () => (await prisma.staff.findMany({ where: { tenantId: T }, orderBy: { id: 'asc' } })).map((s) => `${s.id}:${s.role}`);

beforeEach(async () => {
  await wipe();
  await prisma.tenant.create({ data: { id: T, name: T, slug: T } });
  await person(`${T}-admin`, 'admin');
  await person(`${T}-kasir`, 'kasir');
  await person(`${T}-owner`, 'owner');
});

afterAll(wipe);

describe('restoring a backup that holds the staff accounts', () => {
  const all = [`${T}-admin:admin`, `${T}-kasir:kasir`, `${T}-owner:owner`];

  it.each(['add', 'overwrite', 'reset'])('works for the owner in %s mode', async (mode) => {
    const zip = await backup(`${T}-owner`, 'owner');
    const r = await load(zip, mode, `${T}-owner`, 'owner');
    expect([r.status, r.body.error]).toEqual([200, undefined]);
    expect(await roles()).toEqual(all);
  });

  it('leaves the passwords and status of existing accounts alone on overwrite', async () => {
    await prisma.staff.updateMany({ where: { tenantId: T }, data: { passwordHash: 'kept' } });
    const zip = await backup(`${T}-owner`, 'owner');
    expect((await load(zip, 'overwrite', `${T}-owner`, 'owner')).status).toBe(200);
    const after = await prisma.staff.findMany({ where: { tenantId: T } });
    expect(after.map((s) => [s.passwordHash, s.isActive])).toEqual([['kept', true], ['kept', true], ['kept', true]]);
  });

  it('works for the admin of an installation without an owner', async () => {
    await prisma.staff.delete({ where: { id: `${T}-owner` } });
    // Overwriting above ended the sessions of the restored accounts.
    const zip = await backup(`${T}-admin`, 'admin');
    await prisma.staff.delete({ where: { id: `${T}-kasir` } });
    const r = await load(zip, 'add', `${T}-admin`, 'admin');
    expect([r.status, r.body.error]).toEqual([200, undefined]);
    expect(await roles()).toEqual(all.slice(0, 2));
  });

  it('works on a new installation, without bringing in the old owner', async () => {
    const zip = await backup(`${T}-owner`, 'owner');
    await prisma.staff.deleteMany({ where: { tenantId: T } });
    await person(`${T}-new`, 'owner');
    const r = await load(zip, 'add', `${T}-new`, 'owner');
    expect([r.status, r.body.error]).toEqual([200, undefined]);
    expect(await roles()).toEqual([`${T}-admin:admin`, `${T}-kasir:kasir`, `${T}-new:owner`]);
  });
});
