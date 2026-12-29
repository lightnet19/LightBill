/**
 * Proactive outage notices. Staff confirm each send; the server writes the
 * message from a fixed template, only customers whose service is active and
 * who are under the affected target are told, each kind is sent once, and
 * delivery uses the blast queue (so its anti-ban limits apply).
 */
import { describe, it, expect, beforeEach, afterEach, afterAll, vi } from 'vitest';

vi.mock('@/lib/whatsapp-engine', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/whatsapp-engine')>();
  return { ...actual, runBlastJob: vi.fn(async () => {}) }; // keep the queue, send nothing
});

import prisma from '@/lib/prisma';
import { signToken } from '@/lib/jwt';
import { getWaEngine, runBlastJob } from '@/lib/whatsapp-engine';
import { call } from './helpers/request';
import * as api from '@/app/api/network/incidents/route';

const A = 'tenant-notice-a';
const B = 'tenant-notice-b';
const waEngine = getWaEngine(A);
const token = (t: string, role = 'owner') => signToken({ id: `${t}-s`, username: 's', role, tenantId: t, type: 'staff' }, '1h');

async function wipe() {
  waEngine.blastJob = null;
  for (const t of [A, B]) {
    await prisma.networkIncident.deleteMany({ where: { tenantId: t } });
    await prisma.activityLog.deleteMany({ where: { tenantId: t } });
    await prisma.customer.deleteMany({ where: { tenantId: t } });
    await prisma.odp.deleteMany({ where: { tenantId: t } });
    await prisma.odc.deleteMany({ where: { tenantId: t } });
    await prisma.package.deleteMany({ where: { tenantId: t } });
    await prisma.router.deleteMany({ where: { tenantId: t } });
    await prisma.staff.deleteMany({ where: { tenantId: t } });
  }
}

/** ISP t: ODP P1 holds cust1..cust3 (active, own numbers); P2 holds cust4. */
async function seed(t: string) {
  await prisma.tenant.upsert({ where: { id: t }, update: { name: `NetKita ${t.slice(-1).toUpperCase()}` }, create: { id: t, name: `NetKita ${t.slice(-1).toUpperCase()}`, slug: t } });
  await prisma.staff.create({ data: { id: `${t}-s`, tenantId: t, name: 'Staf', username: `${t}-s`, passwordHash: 'x', role: 'owner' } });
  await prisma.package.create({ data: { id: `${t}-p`, tenantId: t, name: 'P', price: 1, speed: '10M', profileName: 'p' } });
  await prisma.router.create({ data: { id: `${t}-r`, tenantId: t, name: 'R', host: '192.0.2.77', username: 'a', password: 'b' } });
  await prisma.odc.create({ data: { id: `${t}-c`, tenantId: t, name: 'C' } });
  for (const p of ['p1', 'p2']) await prisma.odp.create({ data: { id: `${t}-${p}`, tenantId: t, odcId: `${t}-c`, name: p.toUpperCase() } });
  const mk = (n: number, odp: string) =>
    prisma.customer.create({ data: { id: `${t}-cust${n}`, tenantId: t, routerId: `${t}-r`, packageId: `${t}-p`, odpId: `${t}-${odp}`, name: `Pelanggan ${n}`, phone: `08120000${t.slice(-1) === 'a' ? 1 : 2}0${n}`, pppoeUser: `${t}-u${n}` } });
  await mk(1, 'p1'); await mk(2, 'p1'); await mk(3, 'p1'); await mk(4, 'p2');
}

const post = async (body: Record<string, unknown>, t = A, role = 'owner') => call(api.POST, '/api/network/incidents', { token: await token(t, role), body });
async function incident(over: Record<string, unknown> = {}, t = A) {
  const r = await post({ scope: 'odp', targetId: `${t}-p1`, title: 'Kabel putus', estimatedEnd: '2031-05-10T10:00:00Z', ...over }, t);
  expect(r.status).toBe(200);
  return (await prisma.networkIncident.findFirst({ where: { tenantId: t }, orderBy: { createdAt: 'desc' } }))!;
}
const send = (id: string, kind = 'start', t = A, extra: Record<string, unknown> = {}) => post({ action: 'notice_send', id, kind, ...extra }, t);
const preview = (id: string, kind = 'start', t = A) => post({ action: 'notice_preview', id, kind }, t);
const queue = () => waEngine.blastJob?.queue ?? [];

const saved = { mode: waEngine.gatewayMode, key: waEngine.apiKey, loaded: waEngine.settingsLoaded, cap: waEngine.defaultBlastConfig.dailyLimit };
beforeEach(async () => {
  await wipe(); await seed(A); await seed(B);
  waEngine.settingsLoaded = true;
  waEngine.gatewayMode = 'cloud'; // delivers without a live Baileys socket
  waEngine.apiKey = 'kunci-uji';
  waEngine.defaultBlastConfig.dailyLimit = 1000;
  vi.mocked(runBlastJob).mockClear();
});
afterEach(() => { waEngine.blastJob = null; });
afterAll(async () => {
  await wipe();
  Object.assign(waEngine, { gatewayMode: saved.mode, apiKey: saved.key, settingsLoaded: saved.loaded });
  waEngine.defaultBlastConfig.dailyLimit = saved.cap;
});

describe('who is told', () => {
  it('previews only active customers under the target who have a number, one per number', async () => {
    const inc = await incident();
    await prisma.customer.update({ where: { id: `${A}-cust2` }, data: { status: 'isolir' } });
    await prisma.customer.update({ where: { id: `${A}-cust3` }, data: { phone: null } });
    let r = await preview(inc.id);
    expect(r.json).toMatchObject({ recipients: 1, skippedInactive: 1, skippedNoPhone: 1, alreadySentAt: null, whatsappReady: true, tooMany: false });

    // cust2 is active again and shares cust1's number: two accounts, one message
    const shared = (await prisma.customer.findUnique({ where: { id: `${A}-cust1` } }))!.phone;
    await prisma.customer.update({ where: { id: `${A}-cust2` }, data: { status: 'active', phone: shared } });
    r = await preview(inc.id);
    expect(r.json.recipients).toBe(1);
  });

  it('sends only to customers below the incident, never to another ISP or another ODP', async () => {
    const inc = await incident();
    expect((await send(inc.id)).status).toBe(200);
    expect(queue().map((q) => q.customerId).sort()).toEqual([`${A}-cust1`, `${A}-cust2`, `${A}-cust3`]);
    expect(runBlastJob).toHaveBeenCalledTimes(1);
  });

  it('an ODC incident reaches every ODP under it', async () => {
    const inc = await incident({ scope: 'odc', targetId: `${A}-c` });
    expect((await send(inc.id)).status).toBe(200);
    expect(queue()).toHaveLength(4);
  });
});

describe('what is sent', () => {
  it('uses the fixed template with the customer\'s own name, the title and the estimate', async () => {
    const inc = await incident({ title: 'Kabel feeder putus' });
    await send(inc.id);
    const m = queue().find((q) => q.customerId === `${A}-cust1`)!.message;
    expect(m).toContain('Halo Pelanggan 1');
    expect(m).toContain('pesan otomatis dari NetKita A');
    expect(m).toContain('"Kabel feeder putus"');
    expect(m).toMatch(/Perkiraan selesai: .*Mei/);
    expect(m).not.toContain('Pelanggan 2'); // no other customer's data
  });

  it('says plainly when there is no estimate', async () => {
    const inc = await incident({ estimatedEnd: null });
    await send(inc.id);
    expect(queue()[0].message).toContain('belum dapat kami pastikan');
  });

  it('staff cannot add free text: a custom message in the request is ignored', async () => {
    const inc = await incident();
    await send(inc.id, 'start', A, { message: 'Menang undian! klik http://evil.example', customText: 'iklan' });
    expect(queue().map((q) => q.message).join('\n')).not.toMatch(/evil|undian|iklan/);
  });

  it('keeps the staff-written title on one line', async () => {
    const inc = await incident({ title: 'Putus\n\nKlik http://x.example\u0007 sekarang' });
    await send(inc.id);
    const line = queue()[0].message.split('\n').find((l) => l.includes('Putus'))!;
    expect(line).toContain('Putus Klik http://x.example sekarang');
    expect(queue()[0].message).not.toMatch(/[\u0000-\u0009\u000b-\u001f]/);
  });

  it('the preview shows exactly the message that would be sent', async () => {
    const inc = await incident();
    const p = await preview(inc.id);
    await send(inc.id);
    expect(queue().find((q) => q.customerId === `${A}-cust1`)!.message.replace('Pelanggan 1', 'Budi')).toBe(p.json.sample);
  });
});

describe('guards', () => {
  it('sends each kind once, and records how many were queued', async () => {
    const inc = await incident();
    expect((await send(inc.id)).status).toBe(200);
    const again = await send(inc.id);
    expect(again.status).toBe(409);
    expect(runBlastJob).toHaveBeenCalledTimes(1);
    const row = await prisma.networkIncident.findUnique({ where: { id: inc.id } });
    expect(row).toMatchObject({ noticeCount: 3 });
    expect(row!.noticeAt).not.toBeNull();
    expect((await preview(inc.id)).json.alreadySentAt).not.toBeNull();
    expect(await prisma.activityLog.count({ where: { tenantId: A, action: 'incident_notice' } })).toBe(1);
  });

  it('two simultaneous sends queue one notice, and the winner keeps its record', async () => {
    const inc = await incident();
    // Hold both requests after they have read the incident, so both see "not sent yet"
    // and the only thing left to stop a double send is the atomic claim.
    const model = prisma.networkIncident as unknown as Record<string, unknown>;
    const own = Object.prototype.hasOwnProperty.call(model, 'findFirst');
    const original = (model.findFirst as (a: unknown) => Promise<unknown>).bind(model);
    let arrived = 0;
    let release!: () => void;
    const gate = new Promise<void>((r) => { release = r; });
    model.findFirst = (args: { where?: { id?: string } }) => {
      const result = original(args);
      if (args?.where?.id !== inc.id) return result;
      return result.then(async (row) => { if (++arrived === 2) release(); await gate; return row; });
    };
    try {
      const [x, y] = await Promise.all([send(inc.id), send(inc.id)]);
      expect([x.status, y.status].sort()).toEqual([200, 409]);
    } finally {
      if (own) model.findFirst = original; else delete model.findFirst;
    }
    expect(arrived).toBe(2);
    expect(runBlastJob).toHaveBeenCalledTimes(1);
    expect((await prisma.networkIncident.findUnique({ where: { id: inc.id } }))).toMatchObject({ noticeCount: 3 });
  });

  it('refuses when WhatsApp is not connected, and does not mark the notice as sent', async () => {
    const inc = await incident();
    waEngine.apiKey = '';
    const r = await send(inc.id);
    expect(r.status).toBe(409);
    expect(r.json.error).toMatch(/WhatsApp belum terhubung/);
    expect((await prisma.networkIncident.findUnique({ where: { id: inc.id } }))!.noticeAt).toBeNull();
    expect(waEngine.blastJob).toBeNull();
  });

  it('while another blast is running it waits, and the notice can still be sent afterwards', async () => {
    const inc = await incident();
    waEngine.blastJob = { id: 'lain', status: 'running', queue: [], processedIndex: 0 } as unknown as typeof waEngine.blastJob;
    expect((await send(inc.id)).status).toBe(409);
    expect((await prisma.networkIncident.findUnique({ where: { id: inc.id } }))!.noticeAt).toBeNull();
    waEngine.blastJob = null;
    expect((await send(inc.id)).status).toBe(200);
  });

  it('refuses more recipients than the daily cap rather than sending part of them', async () => {
    const inc = await incident();
    waEngine.defaultBlastConfig.dailyLimit = 2;
    const p = await preview(inc.id);
    expect(p.json).toMatchObject({ recipients: 3, max: 2, tooMany: true });
    const r = await send(inc.id);
    expect(r.status).toBe(400);
    expect(r.json.error).toMatch(/melebihi batas 2/);
    expect((await prisma.networkIncident.findUnique({ where: { id: inc.id } }))!.noticeAt).toBeNull();
    expect(waEngine.blastJob).toBeNull();
  });

  it('counts what was already sent today against the cap', async () => {
    const inc = await incident();
    waEngine.defaultBlastConfig.dailyLimit = 5;
    waEngine.dailySentCount = 3;
    try {
      expect((await preview(inc.id)).json).toMatchObject({ recipients: 3, max: 2, tooMany: true });
      const r = await send(inc.id);
      expect(r.status).toBe(400);
      expect(r.json.error).toMatch(/sisa kuota/);
      expect(waEngine.blastJob).toBeNull();
    } finally {
      waEngine.dailySentCount = 0;
    }
  });

  it('refuses when nobody can be reached', async () => {
    const inc = await incident();
    await prisma.customer.updateMany({ where: { tenantId: A }, data: { phone: null } });
    expect((await send(inc.id)).status).toBe(400);
  });

  it('a resolved incident gets no "outage" notice, and an unknown kind is rejected', async () => {
    const inc = await incident();
    await post({ action: 'resolve', id: inc.id });
    expect((await send(inc.id, 'start')).status).toBe(409);
    expect((await send(inc.id, 'iklan')).status).toBe(400);
  });
});

describe('recovery notice', () => {
  it('only after the incident is resolved and only if customers were told about it', async () => {
    const inc = await incident();
    expect((await send(inc.id, 'resolved')).status).toBe(409); // still active
    await post({ action: 'resolve', id: inc.id });
    expect((await send(inc.id, 'resolved')).status).toBe(409); // nobody was ever told
    expect(waEngine.blastJob).toBeNull();
  });

  it('is sent once, with recovery wording', async () => {
    const inc = await incident();
    await send(inc.id, 'start');
    waEngine.blastJob = null; // the first blast has finished
    await post({ action: 'resolve', id: inc.id });
    expect((await send(inc.id, 'resolved')).status).toBe(200);
    expect(queue()[0].message).toContain('sudah ditangani');
    expect(queue()[0].message).not.toContain('Perkiraan selesai');
    waEngine.blastJob = null;
    expect((await send(inc.id, 'resolved')).status).toBe(409);
    expect(await prisma.networkIncident.findUnique({ where: { id: inc.id } })).toMatchObject({ noticeCount: 3, resolvedNoticeCount: 3 });
  });
});

describe('access', () => {
  it('another ISP\'s staff can neither preview nor send for this ISP\'s incident', async () => {
    const inc = await incident();
    expect((await preview(inc.id, 'start', B)).status).toBe(404);
    expect((await send(inc.id, 'start', B)).status).toBe(404);
    expect(waEngine.blastJob).toBeNull();
    expect((await prisma.networkIncident.findUnique({ where: { id: inc.id } }))!.noticeAt).toBeNull();
  });

  it('a technician (view only) cannot send', async () => {
    const inc = await incident();
    await prisma.staff.create({ data: { id: `${A}-tek`, tenantId: A, name: 'Tek', username: `${A}-tek`, passwordHash: 'x', role: 'teknisi' } });
    const t = await signToken({ id: `${A}-tek`, username: 'tek', role: 'teknisi', tenantId: A, type: 'staff' }, '1h');
    const r = await call(api.POST, '/api/network/incidents', { token: t, body: { action: 'notice_send', id: inc.id, kind: 'start' } });
    expect(r.status).toBe(403);
    expect(waEngine.blastJob).toBeNull();
  });
});
