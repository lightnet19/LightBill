/**
 * WhatsApp AI agent, stage 1. The model is scripted here: what is tested is
 * what OUR code lets it do. The agent is bound to the sender's own customer
 * record, money comes from the invoice code (not the model), usage is
 * limited, a person can take over, and any failure falls back to the menu bot.
 */
import { describe, it, expect, beforeEach, afterEach, afterAll, vi } from 'vitest';

// The bot types for a second or two before sending; no waiting in tests.
vi.mock('@whiskeysockets/baileys', async (orig) => ({ ...(await orig<typeof import('@whiskeysockets/baileys')>()), delay: async () => {} }));
import prisma from '@/lib/prisma';
import { isEncrypted } from '@/lib/crypto';
import { signToken } from '@/lib/jwt';
import { call } from './helpers/request';
import { agentReply, setAiProviderFactoryForTests } from '@/lib/ai/whatsapp-agent';
import { createAiProvider, AiProviderError, type AiItem, type AiProvider, type AiTurn } from '@/lib/ai/provider';
import * as waApi from '@/app/api/whatsapp/route';

const T = 'tenant-ai';
const ME = `${T}-me`;
const OTHER = `${T}-other`;

/** A provider that plays the given turns, one per call, and records what it was sent. */
function scripted(turns: (AiTurn | Error)[]) {
  const seen: { system: string; items: AiItem[] }[] = [];
  let i = 0;
  const provider: AiProvider = {
    async complete(system, items) {
      seen.push({ system, items: [...items] });
      const t = turns[i++];
      if (!t) throw new Error('skrip habis');
      if (t instanceof Error) throw t;
      return t;
    },
  };
  return { provider, seen, calls: () => i };
}
const say = (text: string): AiTurn => ({ text, toolCalls: [] });
const use = (name: string, args: Record<string, unknown> = {}): AiTurn => ({ text: '', toolCalls: [{ id: `c-${name}`, name, args }] });

async function reset() {
  await prisma.rateLimitBucket.deleteMany({ where: { key: { startsWith: 'ai-agent:' } } });
  await prisma.activityLog.deleteMany({ where: { tenantId: T } });
  const convs = await prisma.chatConversation.findMany({ where: { tenantId: T }, select: { id: true } });
  await prisma.chatMessage.deleteMany({ where: { conversationId: { in: convs.map((c) => c.id) } } });
  await prisma.chatConversation.deleteMany({ where: { tenantId: T } });
  await prisma.invoice.deleteMany({ where: { tenantId: T } });
  await prisma.customer.deleteMany({ where: { tenantId: T } });
  await prisma.staff.deleteMany({ where: { tenantId: T } });
  await prisma.package.deleteMany({ where: { tenantId: T } });
  await prisma.router.deleteMany({ where: { tenantId: T } });
}

let conversationId = '';
const customer = { id: ME, tenantId: T, name: 'Budi' };

beforeEach(async () => {
  await reset();
  setAiProviderFactoryForTests(null);
  await prisma.tenant.upsert({ where: { id: T }, update: {}, create: { id: T, name: 'NetKita', slug: T, paymentGateway: 'midtrans', lnbServerUrl: 'https://billing.netkita.example' } });
  await prisma.tenant.update({
    where: { id: T },
    data: { paymentGateway: 'midtrans', lnbServerUrl: 'https://billing.netkita.example', aiAgentEnabled: true, aiProvider: 'openai', aiModel: 'model-uji', aiApiKey: 'kunci-uji', aiPersonaName: 'Lia', aiInfo: 'Jam kantor 08.00-16.00 WIB', aiHourlyLimit: 20, aiDailyLimit: 1000 },
  });
  await prisma.router.create({ data: { id: `${T}-r`, tenantId: T, name: 'R', host: '192.0.2.99', username: 'a', password: 'b' } });
  await prisma.package.create({ data: { id: `${T}-p`, tenantId: T, name: 'Paket 20M', price: 150000, speed: '20M', profileName: 'p' } });
  for (const [id, name] of [[ME, 'Budi'], [OTHER, 'Orang Lain']]) {
    await prisma.customer.create({ data: { id, tenantId: T, routerId: `${T}-r`, packageId: `${T}-p`, name, phone: `0812${id.length}0000`, pppoeUser: `${id}-user`, pppoePass: 'rahasia-pppoe', status: 'isolir' } });
  }
  const conv = await prisma.chatConversation.create({ data: { tenantId: T, customerId: ME, channel: 'whatsapp', openKey: `${T}:${ME}` } });
  conversationId = conv.id;
  await prisma.chatMessage.create({ data: { conversationId, senderType: 'customer', senderName: 'Budi', content: 'tagihan saya berapa?' } });
});
afterEach(() => setAiProviderFactoryForTests(null));
afterAll(reset);

const invoice = (customerId: string, period: string, over: Record<string, unknown> = {}) =>
  prisma.invoice.create({ data: { tenantId: T, customerId, period, periodKey: period, amount: 100000, totalAmount: 113000, status: 'terbit', dueDate: new Date('2031-05-10T00:00:00Z'), ...over } });

const ask = (text: string, provider: AiProvider) => {
  setAiProviderFactoryForTests(() => provider);
  return agentReply(customer, conversationId, text);
};
const toolResults = (items: AiItem[]) => items.filter((i): i is Extract<AiItem, { kind: 'tool_result' }> => i.kind === 'tool_result').map((i) => JSON.parse(i.result));

describe('agent tools', () => {
  it('answers a bill question with the total due, from the database', async () => {
    await invoice(ME, '2031-05');
    const m = scripted([use('lihat_tagihan'), say('Tagihan Kakak Rp 113.000.')]);
    const out = await ask('tagihan saya berapa?', m.provider);
    expect(out).toMatchObject({ handled: true, reply: 'Tagihan Kakak Rp 113.000.', handedOff: false });
    expect(toolResults(m.seen[1].items)[0].belum_dibayar).toEqual([{ periode: '2031-05', total: 'Rp 113.000', jatuh_tempo: '10 Mei 2031', status: 'belum jatuh tempo' }]);
  });

  it('never shows another customer\'s invoices, whatever the model asks for', async () => {
    await invoice(OTHER, '2031-06', { totalAmount: 999000 });
    const m = scripted([
      use('lihat_tagihan', { customerId: OTHER, tenantId: 'tenant-lain' }),
      use('buat_link_bayar', { periode: '2031-06', customerId: OTHER }),
      say('ok'),
    ]);
    await ask('lihat tagihan orang lain', m.provider);
    const results = toolResults(m.seen[2].items);
    expect(results[0].belum_dibayar).toEqual([]);
    expect(results[1].error).toMatch(/Tidak ada tagihan/); // nothing of its own to pay, and the other customer's invoice is not offered
    expect(JSON.stringify(results)).not.toContain('999.000');
  });

  it('gives a payment link to the invoice page with the amount from the invoice', async () => {
    const inv = await invoice(ME, '2031-05');
    const m = scripted([use('buat_link_bayar'), say('Silakan bayar di tautan ini.')]);
    await ask('mau bayar', m.provider);
    expect(toolResults(m.seen[1].items)[0]).toMatchObject({ periode: '2031-05', total: 'Rp 113.000', link_bayar: `https://billing.netkita.example/invoice/${inv.id}` });
  });

  it('asks which month when there are several, and never offers cancelled or paid invoices', async () => {
    await invoice(ME, '2031-04');
    await invoice(ME, '2031-05');
    await invoice(ME, '2031-03', { status: 'batal' });
    await invoice(ME, '2031-02', { status: 'lunas' });
    const m = scripted([use('buat_link_bayar'), say('Bulan apa, Kak?')]);
    await ask('mau bayar', m.provider);
    const r = toolResults(m.seen[1].items)[0];
    expect(r.error).toMatch(/lebih dari satu tagihan/);
    expect(r.pilihan.map((p: { periode: string }) => p.periode)).toEqual(['2031-04', '2031-05']);
  });

  it('says online payment is off instead of inventing a link', async () => {
    await invoice(ME, '2031-05');
    await prisma.tenant.update({ where: { id: T }, data: { paymentGateway: 'none' } });
    const m = scripted([use('buat_link_bayar'), say('Maaf, belum bisa.')]);
    await ask('mau bayar', m.provider);
    expect(toolResults(m.seen[1].items)[0].error).toMatch(/belum diaktifkan/);
  });

  it('never exposes the PPPoE password or phone number to the model', async () => {
    const m = scripted([use('lihat_profil'), say('Paket Kakak 20M.')]);
    await ask('paket saya apa?', m.provider);
    const everything = JSON.stringify(m.seen);
    expect(everything).not.toContain('rahasia-pppoe');
    expect(everything).not.toContain('-user');
    expect(toolResults(m.seen[1].items)[0]).toMatchObject({ nama: 'Budi', paket: 'Paket 20M', status_layanan: expect.stringContaining('terisolir') });
  });

  it('an unknown tool is refused, not run', async () => {
    const m = scripted([use('buka_isolir'), say('Maaf, itu harus lewat staf.')]);
    await ask('buka isolir saya', m.provider);
    expect(toolResults(m.seen[1].items)[0].error).toMatch(/Alat tidak dikenal/);
    expect((await prisma.customer.findUnique({ where: { id: ME } }))!.status).toBe('isolir');
  });

  it('the system prompt carries the ISP persona, honesty rule and general info', async () => {
    const m = scripted([say('Halo Kak')]);
    await ask('halo', m.provider);
    expect(m.seen[0].system).toContain('Lia');
    expect(m.seen[0].system).toContain('NetKita');
    expect(m.seen[0].system).toMatch(/asisten otomatis, bukan manusia/);
    expect(m.seen[0].system).toContain('Jam kantor 08.00-16.00 WIB');
  });
});

describe('handing over and failing safely', () => {
  it('hands the conversation to staff, with a summary, when the model asks', async () => {
    const m = scripted([use('serahkan_ke_staf', { ringkasan: 'Pelanggan komplain uang sudah transfer tapi belum lunas' }), say('Saya teruskan ke tim kami ya, Kak.')]);
    const out = await ask('uang saya sudah ditransfer!', m.provider);
    expect(out).toMatchObject({ handled: true, handedOff: true });
    const conv = await prisma.chatConversation.findUnique({ where: { id: conversationId }, include: { messages: { orderBy: { createdAt: 'asc' } } } });
    expect(conv).toMatchObject({ subject: 'livechat', unreadByStaff: 1 });
    expect(conv!.messages.map((x) => x.senderType)).toEqual(['customer', 'bot', 'system']);
    expect(conv!.messages.at(-1)!.content).toContain('belum lunas');
    expect(await prisma.activityLog.count({ where: { tenantId: T, action: 'ai_agent_handoff' } })).toBe(1);
  });

  it('saves its reply so staff and later turns see the whole conversation', async () => {
    await ask('halo', scripted([say('Halo Kak Budi!')]).provider);
    const m = scripted([say('Siap.')]);
    await ask('terima kasih', m.provider);
    expect(m.seen[0].items.map((i) => (i.kind === 'user' || i.kind === 'assistant' ? `${i.kind}:${i.text}` : i.kind))).toEqual([
      'user:tagihan saya berapa?', 'assistant:Halo Kak Budi!', 'user:terima kasih',
    ]);
  });

  it('falls back to the menu bot when the AI service fails, and leaves no half answer', async () => {
    const out = await ask('halo', scripted([new AiProviderError('timeout')]).provider);
    expect(out).toEqual({ handled: false });
    expect(await prisma.chatMessage.count({ where: { conversationId, senderType: 'bot' } })).toBe(0);
  });

  it('falls back when the model answers with nothing', async () => {
    expect(await ask('halo', scripted([say('   ')]).provider)).toEqual({ handled: false });
  });

  it('stops a model that keeps calling tools and hands over to staff', async () => {
    const m = scripted([use('lihat_profil'), use('lihat_profil'), use('lihat_profil'), use('lihat_profil')]);
    const out = await ask('halo', m.provider);
    expect(out).toMatchObject({ handled: true, handedOff: true });
    expect(m.calls()).toBe(4);
  });

  it('does nothing when the agent is off or not fully configured', async () => {
    const m = scripted([say('x')]);
    await prisma.tenant.update({ where: { id: T }, data: { aiAgentEnabled: false } });
    expect(await ask('halo', m.provider)).toEqual({ handled: false });
    await prisma.tenant.update({ where: { id: T }, data: { aiAgentEnabled: true, aiApiKey: null } });
    expect(await ask('halo', m.provider)).toEqual({ handled: false });
    expect(m.calls()).toBe(0);
  });
});

describe('usage limits', () => {
  it('past the hourly limit a person takes over and the AI is not called', async () => {
    await prisma.tenant.update({ where: { id: T }, data: { aiHourlyLimit: 2 } });
    const m = scripted([say('1'), say('2'), say('3')]);
    expect((await ask('a', m.provider))).toMatchObject({ handled: true, handedOff: false });
    expect((await ask('b', m.provider))).toMatchObject({ handled: true, handedOff: false });
    const third = await ask('c', m.provider);
    expect(third).toMatchObject({ handled: true, handedOff: true });
    expect(m.calls()).toBe(2);
    expect((await prisma.chatConversation.findUnique({ where: { id: conversationId } }))!.subject).toBe('livechat');
  });

  it('past the ISP\'s daily budget the menu bot answers instead', async () => {
    await prisma.tenant.update({ where: { id: T }, data: { aiDailyLimit: 10 } });
    await prisma.rateLimitBucket.create({ data: { key: `ai-agent:tenant:${T}`, count: 10, resetAt: new Date(Date.now() + 3600_000) } });
    const m = scripted([say('x')]);
    expect(await ask('halo', m.provider)).toEqual({ handled: false });
    expect(m.calls()).toBe(0);
  });
});

describe('AI providers', () => {
  const stub = (body: unknown) => {
    const calls: { url: string; headers: Headers; body: Record<string, unknown> }[] = [];
    vi.stubGlobal('fetch', vi.fn(async (url: string, init: RequestInit) => {
      calls.push({ url, headers: new Headers(init.headers), body: JSON.parse(String(init.body)) });
      return new Response(JSON.stringify(body));
    }));
    return calls;
  };
  afterEach(() => vi.unstubAllGlobals());
  const tools = [{ name: 'lihat_profil', description: 'd', parameters: { type: 'object', properties: {} } }];

  it('OpenAI: key in the Authorization header, tools sent, tool call parsed', async () => {
    const calls = stub({ choices: [{ message: { content: null, tool_calls: [{ id: 'x1', function: { name: 'lihat_profil', arguments: '{"a":1}' } }] } }] });
    const turn = await createAiProvider({ provider: 'openai', model: 'm1', apiKey: 'sk-test' }).complete('sistem', [{ kind: 'user', text: 'halo' }], tools);
    expect(calls[0].url).toBe('https://api.openai.com/v1/chat/completions');
    expect(calls[0].headers.get('authorization')).toBe('Bearer sk-test');
    expect(calls[0].body).toMatchObject({ model: 'm1', messages: [{ role: 'system', content: 'sistem' }, { role: 'user', content: 'halo' }] });
    expect(turn.toolCalls).toEqual([{ id: 'x1', name: 'lihat_profil', args: { a: 1 } }]);
  });

  it('Gemini: key in a header, never in the URL; function call parsed', async () => {
    const calls = stub({ candidates: [{ content: { parts: [{ functionCall: { name: 'lihat_profil', args: {} } }] } }] });
    const turn = await createAiProvider({ provider: 'gemini', model: 'g1', apiKey: 'gk-test' }).complete('sistem', [{ kind: 'user', text: 'halo' }], tools);
    expect(calls[0].url).toBe('https://generativelanguage.googleapis.com/v1beta/models/g1:generateContent');
    expect(calls[0].url).not.toContain('gk-test');
    expect(calls[0].headers.get('x-goog-api-key')).toBe('gk-test');
    expect(turn.toolCalls).toEqual([{ id: 'lihat_profil-0', name: 'lihat_profil', args: {} }]);
  });

  it('errors are reported, not swallowed', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('{}', { status: 429 })));
    await expect(createAiProvider({ provider: 'openai', model: 'm', apiKey: 'k' }).complete('s', [{ kind: 'user', text: 'x' }], [])).rejects.toThrow(/429/);
    expect(() => createAiProvider({ provider: 'openai', model: '', apiKey: 'k' })).toThrow(AiProviderError);
    expect(() => createAiProvider({ provider: 'lain', model: 'm', apiKey: 'k' })).toThrow(/tidak dikenal/);
  });
});

describe('AI settings (WhatsApp page API)', () => {
  const owner = () => signToken({ id: `${T}-owner`, username: 'o', role: 'owner', tenantId: T, type: 'staff' }, '1h');
  const save = async (ai: Record<string, unknown>) =>
    call(waApi.POST, '/api/whatsapp', { token: await owner(), body: { action: 'save_ai_settings', ai } });

  beforeEach(async () => {
    await prisma.staff.create({ data: { id: `${T}-owner`, tenantId: T, name: 'Owner', username: `${T}-owner`, passwordHash: 'x', role: 'owner' } });
    await prisma.tenant.update({ where: { id: T }, data: { aiAgentEnabled: false, aiModel: null, aiApiKey: null } });
  });

  it('stores the key encrypted and never returns it', async () => {
    expect((await save({ provider: 'gemini', model: 'g-uji', apiKey: 'rahasia-ai-123', personaName: 'Lia' })).status).toBe(200);
    const raw = await prisma.$queryRawUnsafe<{ aiApiKey: string }[]>('SELECT "aiApiKey" FROM "Tenant" WHERE id = ?', T);
    expect(isEncrypted(raw[0].aiApiKey)).toBe(true);
    const got = await call(waApi.GET, '/api/whatsapp', { token: await owner() });
    expect(got.json.ai).toMatchObject({ provider: 'gemini', model: 'g-uji', hasApiKey: true, personaName: 'Lia', enabled: false });
    expect(got.text).not.toContain('rahasia-ai-123');
  });

  it('keeps the saved key when the field is empty, removes it on null', async () => {
    await save({ model: 'm', apiKey: 'kunci-1' });
    await save({ apiKey: '', personaName: 'Ani' });
    expect((await prisma.tenant.findUnique({ where: { id: T } }))!.aiApiKey).toBe('kunci-1');
    await save({ apiKey: null });
    expect((await prisma.tenant.findUnique({ where: { id: T } }))!.aiApiKey).toBeNull();
  });

  it('cannot be switched on without a model and key', async () => {
    expect((await save({ enabled: true })).status).toBe(400);
    expect((await save({ enabled: true, model: 'm' })).status).toBe(400);
    expect((await save({ enabled: true, model: 'm', apiKey: 'k' })).status).toBe(200);
    expect((await prisma.tenant.findUnique({ where: { id: T } }))!.aiAgentEnabled).toBe(true);
  });

  it('rejects unknown providers and out-of-range limits', async () => {
    expect((await save({ provider: 'bogus' })).status).toBe(400);
    expect((await save({ hourlyLimit: 0 })).status).toBe(400);
    expect((await save({ hourlyLimit: 500 })).status).toBe(400);
    expect((await save({ dailyLimit: 'banyak' })).status).toBe(400);
    expect((await save({ personaName: 'x'.repeat(41) })).status).toBe(400);
  });
});

describe('findings of the first field trial', () => {
  const owner = () => signToken({ id: `${T}-owner`, username: 'o', role: 'owner', tenantId: T, type: 'staff' }, '1h');
  beforeEach(async () => {
    await prisma.staff.create({ data: { id: `${T}-owner`, tenantId: T, name: 'Owner', username: `${T}-owner`, passwordHash: 'x', role: 'owner' } });
    await prisma.tenant.update({ where: { id: T }, data: { aiBaseUrl: null } });
  });
  const save = async (ai: Record<string, unknown>) => call(waApi.POST, '/api/whatsapp', { token: await owner(), body: { action: 'save_ai_settings', ai } });
  const dashboard = async () => (await call(waApi.GET, '/api/whatsapp', { token: await owner() })).json as { ai: Record<string, unknown> };

  it('a new API address never receives the saved key', async () => {
    expect((await save({ baseUrl: 'https://router.example.com/v1' })).status).toBe(400);
    expect((await save({ baseUrl: 'http://example.com/v1', apiKey: 'baru' })).status).toBe(400);
    expect((await save({ baseUrl: 'https://router.example.com/v1/', apiKey: 'baru' })).status).toBe(200);
    expect((await dashboard()).ai.baseUrl).toBe('https://router.example.com/v1');
    expect((await save({ baseUrl: 'https://router.example.com/v1', model: 'lain' })).status).toBe(200);
    expect((await save({ baseUrl: '' })).status).toBe(400);
  });

  it('calls the chosen address and asks for no streaming', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(JSON.stringify({ choices: [{ message: { content: 'ya' } }] })));
    await createAiProvider({ provider: 'openai', model: 'm', apiKey: 'k', baseUrl: 'http://127.0.0.1:20128/v1' }).complete('s', [], []);
    expect(fetchSpy.mock.calls[0][0]).toBe('http://127.0.0.1:20128/v1/chat/completions');
    expect(JSON.parse(String(fetchSpy.mock.calls[0][1]!.body)).stream).toBe(false);
    fetchSpy.mockRestore();
  });

  it('shows the owner how often the AI failed', async () => {
    expect((await dashboard()).ai.failures).toBe(0);
    await ask('halo', scripted([new AiProviderError('Layanan AI menjawab status 500.')]).provider);
    expect((await dashboard()).ai).toMatchObject({ failures: 1, lastFailure: 'Layanan AI menjawab status 500.' });
  });
});

describe('WhatsApp engine wiring', () => {
  it('sends the agent\'s reply, or the menu bot\'s when the agent cannot answer', async () => {
    const { answerWithBot } = await import('@/lib/whatsapp-engine');
    const sent: string[] = [];
    const sock = {
      sendPresenceUpdate: async () => {},
      sendMessage: async (_jid: string, c: { text: string }) => { sent.push(c.text); return {}; },
    } as unknown as Parameters<typeof answerWithBot>[0];
    const cust = (await prisma.customer.findUnique({ where: { id: ME }, include: { package: true } }))!;

    setAiProviderFactoryForTests(() => scripted([say('Halo Kak Budi, ada yang bisa dibantu?')]).provider);
    await answerWithBot(sock, 'x@s.whatsapp.net', '6281200000', 'halo', cust, conversationId);
    expect(sent).toEqual(['Halo Kak Budi, ada yang bisa dibantu?']);

    sent.length = 0;
    setAiProviderFactoryForTests(() => scripted([new AiProviderError('down')]).provider);
    await answerWithBot(sock, 'x@s.whatsapp.net', '6281200000', 'halo', cust, conversationId);
    expect(sent).toHaveLength(1);
    expect(sent[0]).toContain('🤖 *ASISTEN '); // the number-menu bot answered
    expect(sent[0]).toContain('Budi');
  });
});
