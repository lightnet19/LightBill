/**
 * Fifth bug audit: key rotation, the AI agent's Gemini calls,
 * guess limits, and small things staff and customers would trip over.
 */
import { describe, it, expect, afterEach, vi } from 'vitest';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import Database from 'better-sqlite3';
import prisma from '@/lib/prisma';
import { call } from './helpers/request';
import { staffToken } from './helpers/auth';
import { FX } from './setup/fixtures';
import { TEST_DATABASE_URL, TEST_ENCRYPTION_KEY } from './setup/constants';
import { decrypt } from '@/lib/crypto';
import { createAiProvider } from '@/lib/ai/provider';
import { verifyLoginOtp, hashOtp } from '@/lib/client-otp';
import { rateLimitShared } from '@/lib/rate-limit';
import { generateTotpSecret } from '@/lib/totp';
import * as totp from '@/app/api/auth/totp/route';
import * as telegram from '@/app/api/telegram/webhook/[tenantId]/route';
import * as staffApi from '@/app/api/staff/route';

const STAFF = 'staff-ops';
const makeStaff = (over: Record<string, unknown> = {}) => prisma.staff.create({
  data: { id: STAFF, tenantId: FX.tenantId, name: 'Ops', username: 'ops-audit', passwordHash: 'x', role: 'teknisi', ...over },
});

afterEach(async () => {
  vi.unstubAllGlobals();
  await prisma.staff.deleteMany({ where: { id: STAFF } });
});

describe('encryption key rotation', () => {
  it('re-encrypts the staff 2FA secrets too', async () => {
    await makeStaff({ totpSecret: 'JBSWY3DPEHPK3PXP' });
    const dir = mkdtempSync(path.join(tmpdir(), 'rotate-'));
    try {
      const db = path.join(dir, 'copy.db');
      const source = new Database(TEST_DATABASE_URL.replace(/^file:/, ''), { readonly: true });
      await source.backup(db);
      source.close();
      execFileSync('npx', ['tsx', 'scripts/reencrypt.ts', '--apply'], {
        env: { ...process.env, DATABASE_URL: `file:${db}`, ENCRYPTION_KEY: 'kunci-baru', ENCRYPTION_KEY_PREVIOUS: TEST_ENCRYPTION_KEY },
        stdio: 'pipe',
      });
      const copy = new Database(db, { readonly: true });
      const { totpSecret } = copy.prepare('SELECT totpSecret FROM Staff WHERE id = ?').get(STAFF) as { totpSecret: string };
      copy.close();
      const old = process.env.ENCRYPTION_KEY;
      process.env.ENCRYPTION_KEY = 'kunci-baru';
      try { expect(decrypt(totpSecret)).toBe('JBSWY3DPEHPK3PXP'); } finally { process.env.ENCRYPTION_KEY = old; }
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  }, 60_000);
});

describe('Gemini tool calls', () => {
  it('sends the thought signature back, with parallel results in one turn', async () => {
    const sent: { contents: { role: string; parts: Record<string, unknown>[] }[] }[] = [];
    vi.stubGlobal('fetch', vi.fn(async (_url: string, init: RequestInit) => {
      sent.push(JSON.parse(String(init.body)));
      return new Response(JSON.stringify({ candidates: [{ content: { parts: [
        { functionCall: { name: 'lihat_profil', args: {} }, thoughtSignature: 'tanda-1' },
        { functionCall: { name: 'lihat_tagihan', args: {} } },
      ] } }] }));
    }));
    const ai = createAiProvider({ provider: 'gemini', model: 'm', apiKey: 'k' });
    const turn = await ai.complete('s', [{ kind: 'user', text: 'halo' }], []);
    await ai.complete('s', [
      { kind: 'user', text: 'halo' },
      { kind: 'assistant_calls', text: '', calls: turn.toolCalls },
      ...turn.toolCalls.map((c) => ({ kind: 'tool_result' as const, callId: c.id, name: c.name, result: '{}' })),
    ], []);
    const [, model, results, ...rest] = sent[1].contents;
    expect(model.parts.map((p) => p.thoughtSignature)).toEqual(['tanda-1', undefined]);
    expect(results.parts).toHaveLength(2);
    expect(rest).toHaveLength(0);
  });
});

describe('guess limits', () => {
  it('login codes sent at once are each counted against the limit', async () => {
    await prisma.clientLoginOtp.deleteMany({ where: { customerId: FX.customerActive } });
    await prisma.clientLoginOtp.create({ data: { customerId: FX.customerActive, codeHash: hashOtp(FX.customerActive, '123456'), channel: 'whatsapp', expiresAt: new Date(Date.now() + 60_000) } });
    await Promise.all(Array.from({ length: 20 }, () => verifyLoginOtp(FX.customerActive, '000000')));
    // Only five of them were ever compared with the code.
    expect((await prisma.clientLoginOtp.findFirstOrThrow({ where: { customerId: FX.customerActive } })).attempts).toBe(5);
    expect(await verifyLoginOtp(FX.customerActive, '123456')).toBe('too_many_attempts');
    await prisma.clientLoginOtp.deleteMany({ where: { customerId: FX.customerActive } });
  });

  it('a shared limit counts requests that arrive together at the start of a window', async () => {
    const results = await Promise.all(Array.from({ length: 8 }, () => rateLimitShared('ops-audit-burst', 3, 60_000)));
    expect(results.filter((r) => r.success)).toHaveLength(3);
    await prisma.rateLimitBucket.deleteMany({ where: { key: 'ops-audit-burst' } });
  });

  it('a signed-in session cannot keep guessing 2FA codes', async () => {
    const token = await staffToken('admin');
    const id = FX.staffId('admin');
    await prisma.staff.update({ where: { id }, data: { totpSecret: generateTotpSecret(), totpEnabledAt: new Date() } });
    try {
      const guess = () => call(totp.POST, '/api/auth/totp', { token, body: { action: 'regenerate', code: 'bukan-kode' } });
      for (let i = 0; i < 5; i++) expect((await guess()).status).toBe(401);
      expect((await guess()).status).toBe(429);
    } finally {
      await prisma.staff.update({ where: { id }, data: { totpSecret: null, totpEnabledAt: null } });
    }
  });
});

describe('Telegram and staff accounts', () => {
  it('confirms a pairing even when the name breaks Markdown', async () => {
    await prisma.tenant.update({ where: { id: FX.tenantId }, data: { telegramBotToken: 'bot-ops', telegramWebhookSecret: 'rahasia-ops' } });
    await prisma.telegramLinkToken.create({ data: { token: 'tok-ops', customerId: FX.customerActive, expiresAt: new Date(Date.now() + 60_000) } });
    const modes: (string | undefined)[] = [];
    vi.stubGlobal('fetch', vi.fn(async (_url: string, init: RequestInit) => {
      const mode = JSON.parse(String(init.body)).parse_mode;
      modes.push(mode);
      return new Response(JSON.stringify({ ok: !mode }), { status: mode ? 400 : 200 });
    }));
    try {
      const res = await call(telegram.POST, '/x', { params: { tenantId: FX.tenantId }, headers: { 'x-telegram-bot-api-secret-token': 'rahasia-ops' }, body: { message: { text: '/start tok-ops', chat: { id: 7 } } } });
      expect(res.status).toBe(200);
      expect(modes).toEqual(['Markdown', undefined]);
    } finally {
      await prisma.tenant.update({ where: { id: FX.tenantId }, data: { telegramBotToken: null, telegramWebhookSecret: null } });
      await prisma.customer.update({ where: { id: FX.customerActive }, data: { telegramChatId: null } });
    }
  });

  it('editing a disabled account without saying so keeps it disabled', async () => {
    await makeStaff({ isActive: false });
    const res = await call(staffApi.POST, '/api/staff', { token: await staffToken('admin'), body: { action: 'update', id: STAFF, name: 'Ops Baru', username: 'ops-audit', role: 'teknisi' } });
    expect(res.status).toBe(200);
    expect((await prisma.staff.findUniqueOrThrow({ where: { id: STAFF } })).isActive).toBe(false);
  });
});
