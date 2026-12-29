/**
 * Router connection channels, voucher pushes to an unreachable router, and
 * Telegram replies for ISP names that break Markdown.
 */
import { describe, it, expect, vi, beforeEach, afterEach, afterAll } from 'vitest';
import type { Router } from '@prisma/client';
import prisma from '@/lib/prisma';
import { call } from './helpers/request';
import { staffToken } from './helpers/auth';
import { FX } from './setup/fixtures';
import { MultiChannelRouterClient, RouterUnavailableError, type RouterClient } from '@/lib/mikrotik';
import * as hotspot from '@/app/api/hotspot/route';
import * as telegram from '@/app/api/telegram/webhook/[tenantId]/route';

const net = vi.hoisted(() => ({ calls: 0, reachable: false }));
vi.mock('@/lib/mikrotik', async (orig) => ({
  ...(await orig<typeof import('@/lib/mikrotik')>()),
  getRouterClient: () => ({ createHotspotUser: async () => { net.calls++; return net.reachable; } }),
}));

const router = { name: 'R' } as unknown as Router;
const channel = (answer: boolean) => {
  const fn = vi.fn(async () => answer);
  return { fn, client: { removePPPoEActiveConnection: fn, createHotspotUser: fn } as unknown as RouterClient };
};

describe('multi-channel router client', () => {
  it('tries the next channel when the first answers false', async () => {
    const down = channel(false);
    const up = channel(true);
    const client = new MultiChannelRouterClient(router, [down.client, up.client]);
    expect(await client.removePPPoEActiveConnection('budi')).toBe(true);
    expect(up.fn).toHaveBeenCalledOnce();
  });

  it('still answers false when no channel succeeds, and throws without channels', async () => {
    const client = new MultiChannelRouterClient(router, [channel(false).client, channel(false).client]);
    expect(await client.removePPPoEActiveConnection('budi')).toBe(false);
    await expect(new MultiChannelRouterClient(router, []).removePPPoEActiveConnection('budi')).rejects.toThrow(RouterUnavailableError);
  });
});

describe('voucher batch on an unreachable router', () => {
  // Its own router: other tests switch the shared one to RADIUS, which needs no accounts.
  const ROUTER = 'router-channels';
  beforeEach(async () => {
    Object.assign(net, { calls: 0, reachable: false });
    await prisma.router.upsert({
      where: { id: ROUTER }, update: { authMode: 'local' },
      create: { id: ROUTER, tenantId: FX.tenantId, name: 'R-kanal', host: '10.9.9.9', port: 80, username: 'a', password: 'b', authMode: 'local' },
    });
  });
  afterAll(async () => {
    await prisma.voucherBatch.deleteMany({ where: { routerId: ROUTER } });
    await prisma.router.delete({ where: { id: ROUTER } });
  });
  const generate = async (name: string) => call(hotspot.POST, '/api/hotspot', {
    method: 'POST', token: await staffToken('owner'),
    body: { routerId: ROUTER, name, profileName: 'default', price: 0, qty: 50 },
  });
  const cleanup = async (name: string) => prisma.voucherBatch.deleteMany({ where: { tenantId: FX.tenantId, name } });

  it('gives up after three refusals and says how many are missing', async () => {
    const res = await generate('batch-mati');
    expect(res.status).toBe(200);
    expect(net.calls).toBe(3);
    expect(res.json.message).toContain('50 voucher belum masuk');
    await cleanup('batch-mati');
  });

  it('pushes every voucher when the router answers', async () => {
    net.reachable = true;
    const res = await generate('batch-hidup');
    expect(net.calls).toBe(50);
    expect(res.json.message).not.toContain('PERHATIAN');
    await cleanup('batch-hidup');
  });
});

describe('Telegram /start reply', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('is delivered unformatted when the ISP name breaks Markdown', async () => {
    const sent: { parse_mode?: string; text: string }[] = [];
    vi.stubGlobal('fetch', vi.fn(async (_url: string, init: RequestInit) => {
      const body = JSON.parse(String(init.body));
      sent.push(body);
      return body.parse_mode
        ? Response.json({ ok: false }, { status: 400 })
        : Response.json({ ok: true });
    }));
    await prisma.tenant.update({ where: { id: FX.tenantId }, data: { telegramBotToken: '123:abc', telegramWebhookSecret: 'rahasia-uji' } });
    const res = await call(telegram.POST, `/api/telegram/webhook/${FX.tenantId}`, {
      method: 'POST', params: { tenantId: FX.tenantId }, headers: { 'x-telegram-bot-api-secret-token': 'rahasia-uji' },
      body: { message: { text: '/start', chat: { id: 99 } } },
    });
    expect(res.status).toBe(200);
    expect(sent).toHaveLength(2);
    expect(sent[1].parse_mode).toBeUndefined();
    await prisma.tenant.update({ where: { id: FX.tenantId }, data: { telegramBotToken: null, telegramWebhookSecret: null } });
  });
});
