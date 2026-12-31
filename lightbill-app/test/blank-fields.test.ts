/** A field with only spaces passes the browser's "required"; the server must not take it. */
import { describe, it, expect, afterAll } from 'vitest';
import prisma from '@/lib/prisma';
import { signToken } from '@/lib/jwt';
import { call } from './helpers/request';
import { FX } from './setup/fixtures';
import { TEST_TENANT_SLUG } from './setup/constants';
import * as staff from '@/app/api/staff/route';
import * as packages from '@/app/api/packages/route';

const token = () => signToken({ id: FX.staffId('owner'), username: 'owner', role: 'owner', tenantId: FX.tenantId, tenantSlug: TEST_TENANT_SLUG, type: 'staff', ver: 0 }, '1h');
afterAll(async () => {
  await prisma.staff.deleteMany({ where: { name: 'zz-blank' } });
  await prisma.package.deleteMany({ where: { price: 777 } });
});

describe('fields filled with spaces', () => {
  it('make no staff account nobody can log in to', async () => {
    for (const fields of [{ name: 'zz-blank', username: '   ' }, { name: '  ', username: 'zzblank' }]) {
      const res = await call(staff.POST, 'http://x/api/staff', { method: 'POST', token: await token(), body: { action: 'create', password: 'Password-123!', role: 'teknisi', ...fields } });
      expect(res.status).toBe(400);
    }
    expect(await prisma.staff.count({ where: { tenantId: FX.tenantId, username: { in: ['', 'zzblank'] } } })).toBe(0);
  });

  it('make no nameless package', async () => {
    const good = { name: 'zz', speed: '1M/1M', price: 777, profileName: 'p', type: 'pppoe' };
    for (const key of ['name', 'speed', 'profileName']) {
      const res = await call(packages.POST, 'http://x/api/packages', { method: 'POST', token: await token(), body: { ...good, [key]: '  ' } });
      expect([key, res.status]).toEqual([key, 400]);
    }
    expect(await prisma.package.count({ where: { price: 777 } })).toBe(0);
  });
});
