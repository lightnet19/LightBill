/**
 * A blast takes a long time (pauses between messages, a daily limit). Whoever
 * pays or is switched back on meanwhile must not be told they still owe.
 */
import { describe, it, expect, vi, beforeEach, afterEach, afterAll } from 'vitest';

const hooks = vi.hoisted(() => ({ betweenMessages: null as null | (() => Promise<void>) }));
vi.mock('@whiskeysockets/baileys', async (orig) => ({
  ...(await orig<typeof import('@whiskeysockets/baileys')>()),
  delay: async () => { const h = hooks.betweenMessages; hooks.betweenMessages = null; await h?.(); },
}));

import prisma from '@/lib/prisma';
import { signToken } from '@/lib/jwt';
import { getWaEngine } from '@/lib/whatsapp-engine';
import * as waApi from '@/app/api/whatsapp/route';
import * as incidentApi from '@/app/api/network/incidents/route';
import { call } from './helpers/request';

const T = 'tenant-blast-fresh';
const sent: { phone: string; text: string }[] = [];
const engine = () => getWaEngine(T);
const customers = [['a', '081200000001'], ['b', '081200000002']] as const;

async function wipe() {
  await prisma.activityLog.deleteMany({ where: { tenantId: T } });
  await prisma.networkIncident.deleteMany({ where: { tenantId: T } });
  await prisma.invoice.deleteMany({ where: { tenantId: T } });
  await prisma.customer.deleteMany({ where: { tenantId: T } });
  await prisma.tenant.deleteMany({ where: { id: T } });
}

beforeEach(async () => {
  await wipe();
  sent.length = 0;
  hooks.betweenMessages = null;
  await prisma.tenant.create({ data: { id: T, name: 'ISP', slug: T, lnbServerUrl: 'https://isp.example' } });
  await prisma.router.create({ data: { id: `${T}-r`, tenantId: T, name: 'R', host: '192.0.2.11', username: 'u', password: 'p', connectionMode: 'simulation' } });
  await prisma.package.create({ data: { id: `${T}-p`, tenantId: T, name: 'P', price: 100000, speed: '10M', profileName: 'p' } });
  for (const [k, phone] of customers) {
    await prisma.customer.create({ data: { id: `${T}-${k}`, tenantId: T, routerId: `${T}-r`, packageId: `${T}-p`, name: k, phone, status: 'isolir' } });
    await prisma.invoice.create({ data: { id: `${T}-${k}-inv`, tenantId: T, customerId: `${T}-${k}`, period: '2030-01', amount: 100000, status: 'jatuh_tempo', dueDate: new Date('2030-01-10') } });
  }
  await prisma.staff.create({ data: { id: `${T}-owner`, tenantId: T, name: 'o', username: `${T}-owner`, passwordHash: 'x', role: 'owner' } });
  Object.assign(engine(), { gatewayMode: 'cloud', apiKey: 'k', apiUrl: 'https://gw.example', blastJob: null, settingsLoaded: true, dailySentCount: 0, logs: [] });
  vi.stubGlobal('fetch', vi.fn(async (_url: string, init: { body: URLSearchParams }) => {
    sent.push({ phone: init.body.get('target')!, text: init.body.get('message')! });
    return Response.json({ status: true });
  }));
});
afterEach(() => { vi.unstubAllGlobals(); engine().blastJob = null; });
afterAll(wipe);

/** Sends a blast and, after the first message, runs `change` on the other customer. */
async function blast(body: Record<string, unknown>, change: (id: string) => Promise<unknown>) {
  let other = '';
  hooks.betweenMessages = async () => {
    other = sent[0].phone.endsWith('1') ? 'b' : 'a';
    await change(`${T}-${other}`);
  };
  const token = await signToken({ id: `${T}-owner`, tenantId: T, role: 'owner', type: 'staff', ver: 0 });
  const res = await call(waApi.POST, '/api/whatsapp', { token, body: { action: 'send_blast', ...body } });
  expect(res.status).toBe(200);
  await vi.waitFor(() => expect(engine().blastJob!.status).toBe('done'));
  return { toOther: sent.filter((m) => m.phone.endsWith(other === 'a' ? '1' : '2')), job: engine().blastJob! };
}
const pay = (id: string) => prisma.invoice.update({ where: { id: `${id}-inv` }, data: { status: 'lunas' } });
const switchOn = async (id: string) => { await pay(id); await prisma.customer.update({ where: { id }, data: { status: 'active' } }); };

describe('a blast that is still sending', () => {
  it('does not dun someone who has paid in the meantime', async () => {
    const r = await blast({ cohort: 'unpaid', customText: 'Tagihan {tagihan}' }, pay);
    expect(r.toOther).toEqual([]);
    expect(r.job).toMatchObject({ sentCount: 1, skippedCount: 1, failedCount: 0, processedIndex: 2 });
  });

  it('does not tell someone switched back on that they are isolated', async () => {
    const r = await blast({ cohort: 'isolir', customText: 'Layanan Anda diisolir' }, switchOn);
    expect(r.toOther).toEqual([]);
  });

  it('writes the bill as it is when the message leaves', async () => {
    const r = await blast({ cohort: 'all', customText: 'Tagihan {tagihan}' }, (id) =>
      prisma.invoice.update({ where: { id: `${id}-inv` }, data: { amount: 60000 } }));
    expect(r.toOther).toHaveLength(1);
    expect(r.toOther[0].text).toContain('60.000');
  });

  it('still sends an announcement to everyone', async () => {
    const r = await blast({ cohort: 'all', customText: 'Halo {nama}, ada pemeliharaan' }, pay);
    expect(sent).toHaveLength(2);
    expect(r.job.skippedCount).toBe(0);
  });
});

/** An outage notice to both customers; `change` runs after the first message. */
async function outageNotice(change: (incidentId: string) => Promise<unknown>) {
  await prisma.customer.updateMany({ where: { tenantId: T }, data: { status: 'active' } });
  const incident = await prisma.networkIncident.create({ data: { tenantId: T, scope: 'router', routerId: `${T}-r`, title: 'Kabel putus', createdBy: `${T}-owner` } });
  hooks.betweenMessages = async () => { await change(incident.id); };
  const token = await signToken({ id: `${T}-owner`, tenantId: T, role: 'owner', type: 'staff', ver: 0 });
  const res = await call(incidentApi.POST, '/api/network/incidents', { token, body: { action: 'notice_send', kind: 'start', id: incident.id } });
  expect(res.status).toBe(200);
  await vi.waitFor(() => expect(engine().blastJob!.status).toBe('done'));
  return engine().blastJob!;
}

describe('an outage notice that is still sending', () => {
  it('stops announcing an outage that is already over', async () => {
    const job = await outageNotice((id) => prisma.networkIncident.update({ where: { id }, data: { status: 'resolved', resolvedAt: new Date() } }));
    expect(sent).toHaveLength(1);
    expect(job.skippedCount).toBe(1);
  });

  it('gives the latest estimate', async () => {
    await outageNotice((id) => prisma.networkIncident.update({ where: { id }, data: { title: 'Tiang roboh' } }));
    expect(sent.map((m) => m.text.includes('Tiang roboh'))).toEqual([false, true]);
  });
});
