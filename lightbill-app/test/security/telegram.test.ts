import { describe, it, expect, afterEach, vi } from 'vitest';
import prisma from '@/lib/prisma';
import { setupTelegramWebhook } from '@/lib/telegram-engine';
import { call } from '../helpers/request';
import { clientToken } from '../helpers/auth';
import { FX } from '../setup/fixtures';
import * as webhook from '@/app/api/telegram/webhook/[tenantId]/route';
import * as pairing from '@/app/api/client/telegram-pairing/route';

afterEach(() => vi.unstubAllGlobals());

describe('SEC-H05 Telegram webhook', () => {
  it('registers the webhook with a secret_token and stores it', async () => {
    const fetchMock = vi.fn(async () => new Response(JSON.stringify({ ok: true })));
    vi.stubGlobal('fetch', fetchMock);
    expect(await setupTelegramWebhook(FX.tenantId, '123:abc', 'https://billing.example.net')).toBe(true);
    const sent = JSON.parse((fetchMock.mock.calls[0] as unknown as [string, RequestInit])[1].body as string);
    const tenant = await prisma.tenant.findUnique({ where: { id: FX.tenantId } });
    expect(sent.secret_token).toMatch(/^[0-9a-f]{64}$/);
    expect(tenant?.telegramWebhookSecret).toBe(sent.secret_token);
  });

  it('rejects updates without the secret header and links with it', async () => {
    const tenant = await prisma.tenant.update({ where: { id: FX.tenantId }, data: { telegramWebhookSecret: 'a'.repeat(64) } });
    const t = await call(pairing.POST, '/api/client/telegram-pairing', { method: 'POST', token: await clientToken() });
    const token = (t.json?.token ?? (await call(pairing.GET, '/api/client/telegram-pairing', { token: await clientToken() })).json.token) as string;
    expect(token).toMatch(/^LNB-[2-9A-HJ-NP-Z]{10}$/);

    const update = { message: { text: `/start ${token}`, chat: { id: 4242 } } };
    const send = (headers: Record<string, string>) =>
      call(webhook.POST, `/api/telegram/webhook/${FX.tenantId}`, { params: { tenantId: FX.tenantId }, body: update, headers });

    expect((await send({})).status).toBe(401);
    expect((await send({ 'x-telegram-bot-api-secret-token': 'forged' })).status).toBe(401);
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ ok: true }))));
    expect((await send({ 'x-telegram-bot-api-secret-token': tenant!.telegramWebhookSecret! })).status).toBe(200);
    const c = await prisma.customer.findUnique({ where: { id: FX.customerActive } });
    expect(c?.telegramChatId).toBe('4242');
  });
});
