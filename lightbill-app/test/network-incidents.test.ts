/**
 * Network incidents (stage 3). Staff record an outage against a router, ODC or
 * ODP; the WhatsApp agent tells customers below it, and only them. Nothing is
 * recorded by the system on its own: automatic detection only suggests.
 */
import { describe, it, expect, beforeEach, afterAll } from 'vitest';
import prisma from '@/lib/prisma';
import { signToken } from '@/lib/jwt';
import { call } from './helpers/request';
import * as api from '@/app/api/network/incidents/route';
import { runTool, type ToolContext } from '@/lib/ai/tools';

const A = 'tenant-inc-a';
const B = 'tenant-inc-b';
const token = (tenantId: string, role = 'owner') => signToken({ id: `${tenantId}-s`, username: 's', role, tenantId, type: 'staff' }, '1h');

async function wipe() {
  for (const t of [A, B]) {
    await prisma.networkIncident.deleteMany({ where: { tenantId: t } });
    await prisma.activityLog.deleteMany({ where: { tenantId: t } });
    await prisma.ontDevice.deleteMany({ where: { olt: { tenantId: t } } });
    await prisma.oltDevice.deleteMany({ where: { tenantId: t } });
    await prisma.customer.deleteMany({ where: { tenantId: t } });
    await prisma.odp.deleteMany({ where: { tenantId: t } });
    await prisma.odc.deleteMany({ where: { tenantId: t } });
    await prisma.package.deleteMany({ where: { tenantId: t } });
    await prisma.router.deleteMany({ where: { tenantId: t } });
    await prisma.staff.deleteMany({ where: { tenantId: t } });
  }
}

/** ISP A: router R1 with ODC C1 > ODP P1 (cust1, cust2, cust3) and ODP P2 (cust4); cust5 has no ODP; router R2 holds cust6. */
async function seed(t: string) {
  await prisma.tenant.upsert({ where: { id: t }, update: {}, create: { id: t, name: t, slug: t } });
  await prisma.staff.create({ data: { id: `${t}-s`, tenantId: t, name: 'Staf', username: `${t}-s`, passwordHash: 'x', role: 'owner' } });
  await prisma.package.create({ data: { id: `${t}-p`, tenantId: t, name: 'P', price: 1, speed: '10M', profileName: 'p' } });
  for (const r of ['r1', 'r2']) await prisma.router.create({ data: { id: `${t}-${r}`, tenantId: t, name: `Router ${r}`, host: `192.0.2.${r === 'r1' ? 11 : 12}`, username: 'a', password: 'b' } });
  await prisma.odc.create({ data: { id: `${t}-c1`, tenantId: t, name: 'C1' } });
  await prisma.odp.create({ data: { id: `${t}-p1`, tenantId: t, odcId: `${t}-c1`, name: 'P1' } });
  await prisma.odp.create({ data: { id: `${t}-p2`, tenantId: t, odcId: `${t}-c1`, name: 'P2' } });
  const mk = (n: number, router: string, odp: string | null) =>
    prisma.customer.create({ data: { id: `${t}-cust${n}`, tenantId: t, routerId: `${t}-${router}`, packageId: `${t}-p`, odpId: odp ? `${t}-${odp}` : null, name: `Pelanggan ${n}`, phone: `0811${n}${t.length}000`, pppoeUser: `${t}-u${n}` } });
  await mk(1, 'r1', 'p1'); await mk(2, 'r1', 'p1'); await mk(3, 'r1', 'p1'); await mk(4, 'r1', 'p2'); await mk(5, 'r1', null); await mk(6, 'r2', null);
}

beforeEach(async () => { await wipe(); await seed(A); await seed(B); });
afterAll(wipe);

const create = async (body: Record<string, unknown>, t = A, role = 'owner') => call(api.POST, '/api/network/incidents', { token: await token(t, role), body });
const ctx = (n: number, t = A): ToolContext => ({ tenantId: t, customerId: `${t}-cust${n}`, timezone: 'Asia/Jakarta', currency: 'IDR', baseUrl: 'https://x.example', paymentGateway: 'none' });
const area = async (n: number, t = A) => JSON.parse((await runTool(ctx(n, t), 'cek_gangguan_area', {})).result);

describe('recording incidents', () => {
  it('records an incident for the ISP\'s own ODP and logs it', async () => {
    const r = await create({ scope: 'odp', targetId: `${A}-p1`, title: 'Kabel putus', estimatedEnd: '2031-05-10T10:00:00Z' });
    expect(r.status).toBe(200);
    const inc = await prisma.networkIncident.findFirst({ where: { tenantId: A } });
    expect(inc).toMatchObject({ scope: 'odp', odpId: `${A}-p1`, routerId: null, odcId: null, status: 'active', title: 'Kabel putus' });
    expect(await prisma.activityLog.count({ where: { tenantId: A, action: 'create_incident' } })).toBe(1);
  });

  it('refuses a target that belongs to another ISP, for every scope', async () => {
    for (const [scope, id] of [['router', `${B}-r1`], ['odc', `${B}-c1`], ['odp', `${B}-p1`]]) {
      expect((await create({ scope, targetId: id, title: 'x' })).status, scope).toBe(404);
    }
    expect(await prisma.networkIncident.count()).toBe(0);
  });

  it('rejects bad input: missing title, unknown scope, invalid end date', async () => {
    expect((await create({ scope: 'odp', targetId: `${A}-p1`, title: '  ' })).status).toBe(400);
    expect((await create({ scope: 'planet', targetId: `${A}-p1`, title: 'x' })).status).toBe(400);
    expect((await create({ scope: 'odp', targetId: `${A}-p1`, title: 'x', estimatedEnd: 'besok pagi' })).status).toBe(400);
    expect((await create({ scope: 'odp', targetId: { $ne: 1 }, title: 'x' })).status).toBe(400);
  });

  it('allows one active incident per target', async () => {
    await create({ scope: 'odp', targetId: `${A}-p1`, title: 'Satu' });
    expect((await create({ scope: 'odp', targetId: `${A}-p1`, title: 'Dua' })).status).toBe(409);
    expect((await create({ scope: 'odp', targetId: `${A}-p2`, title: 'Lain' })).status).toBe(200);
  });

  it('needs the network permission to record; a technician may only look; a cashier sees nothing', async () => {
    // The role is read from the database, so these are real staff of that role.
    for (const role of ['teknisi', 'kasir']) await prisma.staff.create({ data: { id: `${A}-${role}`, tenantId: A, name: role, username: `${A}-${role}`, passwordHash: 'x', role } });
    const as = (role: string) => signToken({ id: `${A}-${role}`, username: role, role, tenantId: A, type: 'staff' }, '1h');
    const post = async (role: string) => call(api.POST, '/api/network/incidents', { token: await as(role), body: { scope: 'odp', targetId: `${A}-p1`, title: 'x' } });
    expect((await post('teknisi')).status).toBe(403);
    expect((await post('kasir')).status).toBe(403);
    expect((await call(api.GET, '/api/network/incidents', { token: await as('teknisi') })).status).toBe(200);
    expect((await call(api.GET, '/api/network/incidents', { token: await as('kasir') })).status).toBe(403);
    expect((await call(api.GET, '/api/network/incidents')).status).toBe(401);
    expect(await prisma.networkIncident.count()).toBe(0);
  });

  it('updates the estimate, resolves, and refuses to touch another ISP\'s incident', async () => {
    await create({ scope: 'odp', targetId: `${A}-p1`, title: 'Kabel putus' });
    const id = (await prisma.networkIncident.findFirst({ where: { tenantId: A } }))!.id;
    expect((await create({ action: 'update', id, estimatedEnd: '2031-05-10T12:00:00Z', description: 'Teknisi menuju lokasi' })).status).toBe(200);
    expect((await prisma.networkIncident.findUnique({ where: { id } }))!.description).toBe('Teknisi menuju lokasi');

    expect((await create({ action: 'resolve', id }, B)).status).toBe(404);
    expect((await create({ action: 'update', id, title: 'dibajak' }, B)).status).toBe(404);
    expect((await prisma.networkIncident.findUnique({ where: { id } }))!.status).toBe('active');

    expect((await create({ action: 'resolve', id })).status).toBe(200);
    const done = (await prisma.networkIncident.findUnique({ where: { id } }))!;
    expect(done.status).toBe('resolved');
    expect(done.resolvedAt).not.toBeNull();
    expect((await create({ action: 'resolve', id })).status).toBe(409);
    expect((await create({ action: 'update', id, title: 'x' })).status).toBe(409);
  });

  it('lists only this ISP\'s incidents, with how many customers are affected', async () => {
    await create({ scope: 'odc', targetId: `${A}-c1`, title: 'ODC mati' });
    await create({ scope: 'odp', targetId: `${B}-p1`, title: 'Punya B' }, B);
    const r = await call(api.GET, '/api/network/incidents', { token: await token(A) });
    expect(r.json.active.map((i: { title: string }) => i.title)).toEqual(['ODC mati']);
    expect(r.json.active[0].affected).toBe(4); // cust1-4 hang off ODPs under C1
    expect(r.text).not.toContain('Punya B');
  });
});

describe('who the agent tells', () => {
  it('an ODP incident reaches that ODP\'s customers and nobody else', async () => {
    await create({ scope: 'odp', targetId: `${A}-p1`, title: 'Kabel putus', estimatedEnd: '2031-05-10T10:00:00Z' });
    for (const n of [1, 2, 3]) expect((await area(n)).gangguan_tercatat, `pelanggan ${n}`).toBe(true);
    for (const n of [4, 5, 6]) expect((await area(n)).gangguan_tercatat, `pelanggan ${n}`).toBe(false);
  });

  it('an ODC incident reaches every ODP under it; a router incident every customer on that router', async () => {
    await create({ scope: 'odc', targetId: `${A}-c1`, title: 'ODC' });
    const odc = await Promise.all([1, 2, 3, 4, 5, 6].map((n) => area(n)));
    expect(odc.map((r) => r.gangguan_tercatat)).toEqual([true, true, true, true, false, false]);

    await create({ scope: 'router', targetId: `${A}-r2`, title: 'Router 2' });
    expect((await area(6)).gangguan_tercatat).toBe(true);
    expect((await area(5)).gangguan_tercatat).toBe(false);
  });

  it('another ISP\'s incident, or a resolved one, is never reported', async () => {
    await create({ scope: 'router', targetId: `${B}-r1`, title: 'Punya B' }, B);
    expect((await area(1)).gangguan_tercatat).toBe(false);
    await create({ scope: 'odp', targetId: `${A}-p1`, title: 'Selesai' });
    const id = (await prisma.networkIncident.findFirst({ where: { tenantId: A } }))!.id;
    await create({ action: 'resolve', id });
    expect((await area(1)).gangguan_tercatat).toBe(false);
  });

  it('says plainly when there is no recorded incident that this is not a guarantee', async () => {
    const r = await area(1);
    expect(r.gangguan_tercatat).toBe(false);
    expect(r.catatan).toMatch(/BUKAN jaminan/);
  });

  it('reports the estimate, an unknown estimate, and an estimate that has passed', async () => {
    await create({ scope: 'odp', targetId: `${A}-p1`, title: 'Dengan perkiraan', estimatedEnd: new Date(Date.now() + 3600_000).toISOString() });
    expect((await area(1)).gangguan[0].perkiraan_selesai).not.toMatch(/belum ada|lewat/);
    const id = (await prisma.networkIncident.findFirst({ where: { tenantId: A } }))!.id;
    await create({ action: 'update', id, estimatedEnd: null });
    expect((await area(1)).gangguan[0].perkiraan_selesai).toBe('belum ada perkiraan');
    await create({ action: 'update', id, estimatedEnd: new Date(Date.now() - 3600_000).toISOString() });
    expect((await area(1)).gangguan[0].perkiraan_selesai).toMatch(/lewat dari perkiraan/);
  });

  it('does not leak other customers or other incidents\' targets', async () => {
    await create({ scope: 'odp', targetId: `${A}-p1`, title: 'Kabel putus' });
    const text = (await runTool(ctx(1), 'cek_gangguan_area', {})).result;
    expect(text).not.toContain('Pelanggan 2');
    expect(text).not.toContain('cust2');
    expect(text).not.toContain(`${A}-p1`);
  });
});

describe('suggestions (never recorded on their own)', () => {
  const ont = async (n: number, status: string) => {
    const olt = (await prisma.oltDevice.findFirst({ where: { tenantId: A } })) ?? (await prisma.oltDevice.create({ data: { tenantId: A, name: 'OLT', vendor: 'simulation', host: '192.0.2.50', username: 'a', password: 'b' } }));
    return prisma.ontDevice.create({ data: { oltId: olt.id, customerId: `${A}-cust${n}`, ponPort: '1/1/1', onuId: n, status } });
  };
  const suggestions = async (t = A) => (await call(api.GET, '/api/network/incidents', { token: await token(t) })).json.suggestions as { scope: string; targetId: string; affected: number }[];

  it('suggests an ODP when most of its ONTs lost signal', async () => {
    for (const n of [1, 2, 3]) await ont(n, 'los');
    expect(await suggestions()).toEqual([expect.objectContaining({ scope: 'odp', targetId: `${A}-p1`, affected: 3 })]);
    expect(await prisma.networkIncident.count()).toBe(0);
  });

  it('does not suggest for a couple of dead ONTs, merely offline ONTs, or a minority', async () => {
    await ont(1, 'los'); await ont(2, 'los');
    expect(await suggestions()).toEqual([]);
    await prisma.ontDevice.deleteMany({});
    for (const n of [1, 2, 3]) await ont(n, 'offline');
    expect(await suggestions()).toEqual([]);
  });

  it('does not suggest when the dead ONTs are only a small share of a busy ODP', async () => {
    for (const n of [1, 2, 3]) await ont(n, 'los');
    for (let n = 11; n < 15; n++) {
      await prisma.customer.create({ data: { id: `${A}-cust${n}`, tenantId: A, routerId: `${A}-r1`, packageId: `${A}-p`, odpId: `${A}-p1`, name: `Tambahan ${n}`, phone: `0899${n}000`, pppoeUser: `${A}-u${n}` } });
      await ont(n, 'online'); // 3 of 7 ONTs lost signal: under half
    }
    expect(await suggestions()).toEqual([]);
    await prisma.ontDevice.update({ where: { customerId: `${A}-cust11` }, data: { status: 'los' } }); // 4 of 7: over half
    expect(await suggestions()).toEqual([expect.objectContaining({ scope: 'odp', affected: 7 })]);
  });

  it('suggests a router that stopped answering, but not one never checked, and not twice', async () => {
    expect(await suggestions()).toEqual([]);
    await prisma.router.update({ where: { id: `${A}-r1` }, data: { isOnline: false, lastCheck: new Date() } });
    expect(await suggestions()).toEqual([expect.objectContaining({ scope: 'router', targetId: `${A}-r1`, affected: 5 })]);
    await create({ scope: 'router', targetId: `${A}-r1`, title: 'Sudah dicatat' });
    expect(await suggestions()).toEqual([]);
  });

  it('suggestions never include another ISP\'s routers or ODPs', async () => {
    await prisma.router.update({ where: { id: `${B}-r1` }, data: { isOnline: false, lastCheck: new Date() } });
    expect(await suggestions()).toEqual([]);
  });
});
