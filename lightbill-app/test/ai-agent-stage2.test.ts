/**
 * WhatsApp AI agent, stage 2: modem check and tickets. The model is scripted;
 * what is tested is what OUR code lets it do: the modem verdict is the one the
 * OLT dashboard shows, the live router check is capped and fails soft, tickets
 * are not duplicated, and nothing crosses customers or ISPs.
 */
import { describe, it, expect, beforeEach, afterEach, afterAll, vi } from 'vitest';

vi.mock('@whiskeysockets/baileys', async (orig) => ({ ...(await orig<typeof import('@whiskeysockets/baileys')>()), delay: async () => {} }));
const routerMock = vi.hoisted(() => ({ active: [] as { name: string; uptime: string }[], fail: false, calls: 0 }));
vi.mock('@/lib/mikrotik', async (orig) => ({
  ...(await orig<typeof import('@/lib/mikrotik')>()),
  getRouterClient: () => ({
    getPPPoEActiveConnections: async () => {
      routerMock.calls++;
      if (routerMock.fail) throw new Error('timeout');
      return routerMock.active;
    },
  }),
}));
import prisma from '@/lib/prisma';
import { signToken } from '@/lib/jwt';
import { call } from './helpers/request';
import { agentReply, setAiProviderFactoryForTests } from '@/lib/ai/whatsapp-agent';
import type { AiItem, AiProvider, AiTurn } from '@/lib/ai/provider';
import * as oltHealth from '@/app/api/olt/health/route';

const T = 'tenant-ai2';
const ME = `${T}-me`;
const OTHER = `${T}-other`;

function scripted(turns: AiTurn[]) {
  const seen: { system: string; items: AiItem[] }[] = [];
  let i = 0;
  const provider: AiProvider = {
    async complete(system, items) {
      seen.push({ system, items: [...items] });
      const t = turns[i++];
      if (!t) throw new Error('skrip habis');
      return t;
    },
  };
  return { provider, seen };
}
const say = (text: string): AiTurn => ({ text, toolCalls: [] });
const use = (name: string, args: Record<string, unknown> = {}): AiTurn => ({ text: '', toolCalls: [{ id: `c-${name}`, name, args }] });
const results = (items: AiItem[]) => items.filter((i): i is Extract<AiItem, { kind: 'tool_result' }> => i.kind === 'tool_result').map((i) => JSON.parse(i.result));

async function reset() {
  await prisma.rateLimitBucket.deleteMany({ where: { key: { startsWith: 'ai-' } } });
  await prisma.activityLog.deleteMany({ where: { tenantId: T } });
  await prisma.ticketMessage.deleteMany({ where: { ticket: { tenantId: T } } });
  await prisma.ticket.deleteMany({ where: { tenantId: T } });
  await prisma.ontDevice.deleteMany({ where: { olt: { tenantId: T } } });
  await prisma.oltDevice.deleteMany({ where: { tenantId: T } });
  const convs = await prisma.chatConversation.findMany({ where: { tenantId: T }, select: { id: true } });
  await prisma.chatMessage.deleteMany({ where: { conversationId: { in: convs.map((c) => c.id) } } });
  await prisma.chatConversation.deleteMany({ where: { tenantId: T } });
  await prisma.customer.deleteMany({ where: { tenantId: T } });
  await prisma.staff.deleteMany({ where: { tenantId: T } });
  await prisma.package.deleteMany({ where: { tenantId: T } });
  await prisma.router.deleteMany({ where: { tenantId: T } });
}

let conversationId = '';
const customer = { id: ME, tenantId: T, name: 'Budi' };

beforeEach(async () => {
  await reset();
  routerMock.active = [];
  routerMock.fail = false;
  routerMock.calls = 0;
  setAiProviderFactoryForTests(null);
  await prisma.tenant.upsert({ where: { id: T }, update: {}, create: { id: T, name: 'NetKita2', slug: T, paymentGateway: 'midtrans' } });
  await prisma.tenant.update({ where: { id: T }, data: { aiAgentEnabled: true, aiProvider: 'openai', aiModel: 'model-uji', aiApiKey: 'kunci-uji', aiHourlyLimit: 50, aiDailyLimit: 1000, oltAlertThresholdWarn: -26, oltAlertThresholdCrit: -28 } });
  await prisma.router.create({ data: { id: `${T}-r`, tenantId: T, name: 'R', host: '192.0.2.98', username: 'a', password: 'b' } });
  await prisma.package.create({ data: { id: `${T}-p`, tenantId: T, name: 'Paket 20M', price: 150000, speed: '20M', profileName: 'p' } });
  for (const [id, name] of [[ME, 'Budi'], [OTHER, 'Orang Lain']]) {
    await prisma.customer.create({ data: { id, tenantId: T, routerId: `${T}-r`, packageId: `${T}-p`, name, phone: `0813${id.length}0000`, pppoeUser: `${id}-user`, pppoePass: 'x', status: 'active' } });
  }
  const conv = await prisma.chatConversation.create({ data: { tenantId: T, customerId: ME, channel: 'whatsapp', openKey: `${T}:${ME}` } });
  conversationId = conv.id;
  await prisma.chatMessage.create({ data: { conversationId, senderType: 'customer', senderName: 'Budi', content: 'internet mati' } });
});
afterEach(() => setAiProviderFactoryForTests(null));
afterAll(reset);

const ask = (text: string, provider: AiProvider) => {
  setAiProviderFactoryForTests(() => provider);
  return agentReply(customer, conversationId, text);
};
async function addOnt(customerId: string, over: Record<string, unknown> = {}) {
  const olt = (await prisma.oltDevice.findFirst({ where: { tenantId: T } })) ?? (await prisma.oltDevice.create({ data: { tenantId: T, name: 'OLT', vendor: 'simulation', host: '192.0.2.97', username: 'a', password: 'b' } }));
  return prisma.ontDevice.create({ data: { oltId: olt.id, customerId, ponPort: '1/1/1', onuId: customerId === ME ? 1 : 2, status: 'online', rxPower: -20, lastPolled: new Date(), ...over } });
}

describe('cek_modem', () => {
  it.each([
    ['online', -20, 'normal'],
    ['online', -27, 'sinyal lemah'],
    ['online', -29, 'sangat lemah'],
    ['online', null, 'normal'],
    ['los', -20, 'mati'],
    ['offline', -20, 'mati'],
  ])('ONT %s with rx %s is reported as "%s", the same verdict as the OLT dashboard', async (status, rx, expected) => {
    await addOnt(ME, { status, rxPower: rx });
    const m = scripted([use('cek_modem'), say('ok')]);
    await ask('internet mati', m.provider);
    expect(results(m.seen[1].items)[0].modem.kondisi).toContain(expected);
  });

  it('gives the same verdict as the OLT dashboard for every kind of ONT', async () => {
    const cases: [string, number | null][] = [['online', -20], ['online', -27], ['online', -29], ['online', null], ['los', -20], ['offline', -20]];
    const kinds = ['normal', 'sinyal lemah', 'sangat lemah', 'normal', 'mati', 'mati'];
    const dash = ['online', 'warning', 'critical', 'online', 'offline', 'offline'];
    await prisma.staff.create({ data: { id: `${T}-o`, tenantId: T, name: 'Owner', username: `${T}-o`, passwordHash: 'x', role: 'owner' } });
    const token = await signToken({ id: `${T}-o`, username: 'o', role: 'owner', tenantId: T, type: 'staff' }, '1h');
    for (let i = 0; i < cases.length; i++) {
      await prisma.ontDevice.deleteMany({ where: { olt: { tenantId: T } } });
      await addOnt(ME, { status: cases[i][0], rxPower: cases[i][1] });
      await prisma.rateLimitBucket.deleteMany({ where: { key: { startsWith: 'ai-modem:' } } });
      const m = scripted([use('cek_modem'), say('ok')]);
      await ask('cek', m.provider);
      expect(results(m.seen[1].items)[0].modem.kondisi, `agen untuk ${cases[i]}`).toContain(kinds[i]);
      const res = await call(oltHealth.GET, '/api/olt/health', { token });
      const body = res.json as { problematicOnts: { level: string }[]; summary: Record<string, number> };
      const level = body.problematicOnts[0]?.level ?? 'online';
      expect(level, `dasbor untuk ${cases[i]}`).toBe(dash[i]);
    }
  });

  it('reads the ISP\'s own thresholds', async () => {
    await prisma.tenant.update({ where: { id: T }, data: { oltAlertThresholdWarn: -22, oltAlertThresholdCrit: -25 } });
    await addOnt(ME, { rxPower: -23 });
    const m = scripted([use('cek_modem'), say('ok')]);
    await ask('lambat', m.provider);
    expect(results(m.seen[1].items)[0].modem.kondisi).toContain('lemah');
  });

  it('reports the PPPoE session from the router, matched to this customer only', async () => {
    routerMock.active = [{ name: `${OTHER}-user`, uptime: '1d' }];
    const m = scripted([use('cek_modem'), say('ok')]);
    await ask('mati', m.provider);
    expect(results(m.seen[1].items)[0].sesi_internet).toEqual({ tersambung: false });

    routerMock.active = [{ name: `${ME}-user`, uptime: '3h2m' }];
    await prisma.rateLimitBucket.deleteMany({ where: { key: { startsWith: 'ai-modem:' } } });
    const m2 = scripted([use('cek_modem'), say('ok')]);
    await ask('mati lagi', m2.provider);
    expect(results(m2.seen[1].items)[0].sesi_internet).toEqual({ tersambung: true, lama_tersambung: '3h2m' });
  });

  it('says so when the router cannot be reached instead of guessing', async () => {
    routerMock.fail = true;
    await addOnt(ME);
    const m = scripted([use('cek_modem'), say('ok')]);
    await ask('mati', m.provider);
    const r = results(m.seen[1].items)[0];
    expect(r.sesi_internet.catatan).toMatch(/tidak bisa dihubungi/);
    expect(r.modem.kondisi).toBe('normal');
  });

  it('caps live router checks per customer', async () => {
    for (let i = 0; i < 4; i++) {
      const m = scripted([use('cek_modem'), say('ok')]);
      await ask('cek', m.provider);
    }
    expect(routerMock.calls).toBe(3);
  });

  it('copes with a customer who has no ONT', async () => {
    const m = scripted([use('cek_modem'), say('ok')]);
    await ask('mati', m.provider);
    expect(results(m.seen[1].items)[0].modem.kondisi).toBe('tidak terpantau');
  });

  it('does not insist on isolation when the router still shows a session', async () => {
    await prisma.customer.update({ where: { id: ME }, data: { status: 'isolir' } });
    routerMock.active = [{ name: `${ME}-user`, uptime: '1d' }];
    const m = scripted([use('cek_modem'), say('ok')]);
    await ask('lambat', m.provider);
    expect(results(m.seen[1].items)[0].catatan).toContain('masih tersambung');
  });

  it('tells the model when the service is isolated for billing', async () => {
    await prisma.customer.update({ where: { id: ME }, data: { status: 'isolir' } });
    const m = scripted([use('cek_modem'), say('ok')]);
    await ask('mati', m.provider);
    expect(results(m.seen[1].items)[0].layanan).toMatch(/terisolir/);
  });
});

describe('tickets', () => {
  it('creates a ticket with the diagnosis attached, bound to this customer', async () => {
    await addOnt(ME, { status: 'los' });
    const m = scripted([use('cek_modem'), use('buat_tiket', { subjek: 'Internet mati', keterangan: 'Tidak ada internet sejak pagi', customerId: OTHER, tenantId: 'x' }), say('Tiket dibuat.')]);
    await ask('mati', m.provider);
    const tickets = await prisma.ticket.findMany({ where: { tenantId: T }, include: { messages: true } });
    expect(tickets).toHaveLength(1);
    expect(tickets[0]).toMatchObject({ customerId: ME, subject: 'Internet mati', category: 'GANGGUAN', status: 'OPEN' });
    expect(tickets[0].messages[0].message).toContain('Tidak ada internet sejak pagi');
    expect(tickets[0].messages[0].message).toContain('[Pemeriksaan otomatis]');
    expect(tickets[0].messages[0].message).toContain('mati');
    expect(await prisma.ticket.count({ where: { customerId: OTHER } })).toBe(0);
  });

  it('does not create a second ticket while one is still open; the report is added to it', async () => {
    const m1 = scripted([use('buat_tiket', { subjek: 'Mati', keterangan: 'pertama' }), say('ok')]);
    await ask('mati', m1.provider);
    const m2 = scripted([use('buat_tiket', { subjek: 'Mati lagi', keterangan: 'kedua' }), say('ok')]);
    await ask('masih mati', m2.provider);
    const tickets = await prisma.ticket.findMany({ where: { tenantId: T }, include: { messages: true } });
    expect(tickets).toHaveLength(1);
    expect(tickets[0].messages.map((x) => x.message)).toEqual(['pertama', 'kedua']);
    expect(results(m2.seen[1].items)[0].catatan).toMatch(/sudah punya tiket/);
  });

  it('opens a new ticket once the earlier one is resolved', async () => {
    const m1 = scripted([use('buat_tiket', { subjek: 'Mati', keterangan: 'a' }), say('ok')]);
    await ask('mati', m1.provider);
    await prisma.ticket.updateMany({ where: { tenantId: T }, data: { status: 'RESOLVED' } });
    const m2 = scripted([use('buat_tiket', { subjek: 'Mati lagi', keterangan: 'b' }), say('ok')]);
    await ask('mati lagi', m2.provider);
    expect(await prisma.ticket.count({ where: { tenantId: T } })).toBe(2);
  });

  it('refuses an empty ticket and clamps long text and unknown categories', async () => {
    const m = scripted([use('buat_tiket', { subjek: '  ', keterangan: '' }), use('buat_tiket', { subjek: 'x'.repeat(500), keterangan: 'y'.repeat(5000), kategori: 'HAPUS_SEMUA' }), say('ok')]);
    await ask('tiket', m.provider);
    expect(results(m.seen[2].items)[0].error).toMatch(/wajib/);
    const t = await prisma.ticket.findFirst({ where: { tenantId: T }, include: { messages: true } });
    expect(t!.subject).toHaveLength(120);
    expect(t!.category).toBe('GANGGUAN');
    expect(t!.messages[0].message).toHaveLength(1000);
  });

  it('shows the status of this customer\'s latest ticket only, with the technician', async () => {
    const tech = await prisma.staff.create({ data: { tenantId: T, name: 'Pak Teknisi', username: `${T}-t`, passwordHash: 'x', role: 'teknisi' } });
    await prisma.ticket.create({ data: { tenantId: T, customerId: OTHER, subject: 'Tiket orang lain', status: 'IN_PROGRESS' } });
    const none = scripted([use('status_tiket'), say('ok')]);
    await ask('tiket saya?', none.provider);
    expect(results(none.seen[1].items)[0].error).toMatch(/belum pernah/);

    await prisma.ticket.create({ data: { tenantId: T, customerId: ME, subject: 'Mati', status: 'IN_PROGRESS', staffId: tech.id } });
    const m = scripted([use('status_tiket'), say('ok')]);
    await ask('tiket saya?', m.provider);
    expect(results(m.seen[1].items)[0]).toMatchObject({ judul: 'Mati', status: 'sedang dikerjakan', ditangani_oleh: 'Pak Teknisi' });
    expect(JSON.stringify(m.seen)).not.toContain('Tiket orang lain');
  });

  it('the prompt sends outage questions to the area check first and forbids claiming the network is fine', async () => {
    const m = scripted([say('halo')]);
    await ask('halo', m.provider);
    expect(m.seen[0].system).toContain('cek_gangguan_area');
    expect(m.seen[0].system).toContain('cek_modem');
    expect(m.seen[0].system).toMatch(/jangan menyatakan jaringan pasti normal/);
  });
});
