/**
 * Staff who may edit a device but not see its credentials (noc) get the secret
 * fields empty, and the edit form sends them back that way. Saving must not
 * erase them.
 */
import { describe, it, expect, afterEach } from 'vitest';
import prisma from '@/lib/prisma';
import { encrypt, decryptOrNull } from '@/lib/crypto';
import { call } from './helpers/request';
import { staffToken } from './helpers/auth';
import { FX } from './setup/fixtures';
import * as routers from '@/app/api/routers/route';
import * as olt from '@/app/api/olt/[oltId]/route';

afterEach(async () => {
  await prisma.router.deleteMany({ where: { id: 'router-secret' } });
  await prisma.oltDevice.deleteMany({ where: { id: 'olt-secret' } });
});

const router = () =>
  prisma.router.create({ data: { id: 'router-secret', tenantId: FX.tenantId, name: 'R', host: '192.0.2.9', username: 'u', password: encrypt('pw'), authMode: 'radius', radiusSecret: 'rahasia-radius' } });
/** What the dashboard form sends back after a role without credential access opens a device. */
const routerForm = { id: 'router-secret', name: 'R baru', host: '192.0.2.9', port: 443, username: 'u', authMode: 'radius', radiusSecret: '' };
const saveRouter = async (role: 'noc' | 'admin', body: object) => call(routers.PUT, '/api/routers', { method: 'PUT', token: await staffToken(role), body });
const storedRouter = () => prisma.router.findUniqueOrThrow({ where: { id: 'router-secret' } });

describe('router secrets', () => {
  it('survive an edit by staff who cannot see them', async () => {
    await router();
    const res = await saveRouter('noc', routerForm);
    expect(res.status).toBe(200);
    expect(await storedRouter()).toMatchObject({ name: 'R baru', radiusSecret: 'rahasia-radius' });
    expect(decryptOrNull((await storedRouter()).password)).toBe('pw');
    // nor are they handed back in the answer
    expect(res.text).not.toContain('rahasia-radius');
    expect(res.json.password).toBeUndefined();
  });

  it('can be replaced by them, and cleared by staff who see them', async () => {
    await router();
    await saveRouter('noc', { ...routerForm, radiusSecret: 'baru' });
    expect((await storedRouter()).radiusSecret).toBe('baru');
    await saveRouter('admin', routerForm);
    expect((await storedRouter()).radiusSecret).toBeNull();
  });
});

describe('OLT secrets', () => {
  const make = () =>
    prisma.oltDevice.create({ data: { id: 'olt-secret', tenantId: FX.tenantId, name: 'O', vendor: 'zte', host: '192.0.2.10', username: encrypt('u'), password: encrypt('pw'), enablePass: encrypt('enable'), agentToken: encrypt('token') } });
  const save = async (role: 'noc' | 'admin') =>
    call(olt.PUT, '/x', { method: 'PUT', token: await staffToken(role), params: { oltId: 'olt-secret' }, body: { name: 'O baru', vendor: 'zte', host: '192.0.2.10', enablePass: '', agentToken: '' } });
  const stored = async () => {
    const o = await prisma.oltDevice.findUniqueOrThrow({ where: { id: 'olt-secret' } });
    return [decryptOrNull(o.password), o.enablePass && decryptOrNull(o.enablePass), o.agentToken && decryptOrNull(o.agentToken)];
  };

  it('survive an edit by staff who cannot see them', async () => {
    await make();
    expect((await save('noc')).status).toBe(200);
    expect(await stored()).toEqual(['pw', 'enable', 'token']);
  });

  it('can be cleared by staff who see them', async () => {
    await make();
    await save('admin');
    expect(await stored()).toEqual(['pw', null, null]);
  });
});
