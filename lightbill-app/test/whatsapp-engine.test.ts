/**
 * WhatsApp engine: the cloud gateway must really send, and the blast queue
 * must respect its anti-ban limits: never two sending loops, never past the
 * daily limit, counted per local (WIB) day.
 */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import {
  getWaEngine, createBlastJob, runBlastJob, pauseBlastJob, resumeBlastJob, sendWhatsAppMessage,
  isWhatsAppReady, blastConfigError, BlastBusyError, autoStartWhatsAppEngines, hasSavedWhatsAppSession, whatsappSessionDir, type BlastConfig,
} from '@/lib/whatsapp-engine';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { sendNotification } from '@/lib/notification-service';
import { FX } from './setup/fixtures';
import prisma from '@/lib/prisma';
const waEngine = getWaEngine(FX.tenantId);

const fast: Partial<BlastConfig> = { minDelayMs: 1, maxDelayMs: 1, batchSize: 50, batchCooldownMs: 1, dailyLimit: 1000, typingSimulation: false };
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

let sent: { url: string; auth: string | null; target: string; message: string }[] = [];
let reply: { status: number; body: unknown } = { status: 200, body: { status: true } };

function stubFonnte() {
  vi.stubGlobal('fetch', vi.fn(async (url: string | URL, init?: RequestInit) => {
    const form = new URLSearchParams(String(init?.body ?? ''));
    sent.push({ url: String(url), auth: new Headers(init?.headers).get('authorization'), target: form.get('target')!, message: form.get('message')! });
    return new Response(JSON.stringify(reply.body), { status: reply.status });
  }));
}

const queue = (n: number) => Array.from({ length: n }, (_, i) => ({ phone: `08123400${String(i).padStart(4, '0')}`, message: `Halo ${i}` }));

async function waitDone(timeout = 3000) {
  const t0 = Date.now();
  while (waEngine.blastJob && ['running', 'queued'].includes(waEngine.blastJob.status) && Date.now() - t0 < timeout) await sleep(5);
}

beforeEach(() => {
  sent = [];
  reply = { status: 200, body: { status: true } };
  stubFonnte();
  Object.assign(waEngine, {
    gatewayMode: 'cloud', apiUrl: 'https://api.fonnte.com', apiKey: 'fonnte-token', status: 'disconnected', sock: null,
    blastJob: null, dailySentCount: 0, settingsLoaded: true,
  });
  waEngine.dailyCountResetDate = '2000-01-01';
});
afterEach(async () => {
  if (waEngine.blastJob) waEngine.blastJob.status = 'done';
  waEngine.blastJob = null;
  await sleep(10);
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe('cloud gateway', () => {
  it('sends through the provider and reports its answer', async () => {
    expect(await sendWhatsAppMessage(FX.tenantId, '0812-3456-789', 'Tagihan Anda')).toBe(true);
    expect(sent).toEqual([{ url: 'https://api.fonnte.com/send', auth: 'fonnte-token', target: '628123456789', message: 'Tagihan Anda' }]);

    reply = { status: 200, body: { status: false, reason: 'invalid token' } };
    expect(await sendWhatsAppMessage(FX.tenantId, '08123456789', 'x')).toBe(false);
    reply = { status: 500, body: {} };
    expect(await sendWhatsAppMessage(FX.tenantId, '08123456789', 'x')).toBe(false);
  });

  it('does not pretend to send without an API key', async () => {
    waEngine.apiKey = '';
    expect(isWhatsAppReady(FX.tenantId)).toBe(false);
    expect(await sendWhatsAppMessage(FX.tenantId, '08123456789', 'x')).toBe(false);
    expect(sent).toHaveLength(0);
  });

  it('is used by customer notifications', async () => {
    expect(isWhatsAppReady(FX.tenantId)).toBe(true);
    const res = await sendNotification(FX.customerActive, { subject: 'Tes', text: 'Pesan tes' });
    expect(res).toMatchObject({ success: true, channelUsed: 'whatsapp' });
    expect(sent.map((s) => s.message)).toEqual(['Pesan tes']);
  });
});

describe('local gateway (Baileys)', () => {
  type Call = [string, ...unknown[]];
  function fakeSocket(opts: { fail?: boolean } = {}) {
    const calls: Call[] = [];
    const sock = {
      sendPresenceUpdate: async (state: string, jid: string) => { calls.push(['presence', state, jid]); },
      sendMessage: async (jid: string, content: { text: string }) => {
        if (opts.fail) throw new Error('Connection Closed');
        calls.push(['message', jid, content.text]);
        return {};
      },
    };
    return { sock, calls };
  }

  beforeEach(() => { waEngine.gatewayMode = 'local'; });

  it('sends through the connected socket, after showing "typing"', async () => {
    const { sock, calls } = fakeSocket();
    Object.assign(waEngine, { status: 'connected', sock });
    waEngine.defaultBlastConfig.typingDurationMs = 1;
    expect(isWhatsAppReady(FX.tenantId)).toBe(true);
    expect(await sendWhatsAppMessage(FX.tenantId, '0812-3456-789', 'Kuitansi')).toBe(true);
    expect(calls).toEqual([
      ['presence', 'composing', '628123456789@s.whatsapp.net'],
      ['presence', 'paused', '628123456789@s.whatsapp.net'],
      ['message', '628123456789@s.whatsapp.net', 'Kuitansi'],
    ]);
    expect(sent).toHaveLength(0); // never the cloud API in local mode
  });

  it('reports a failure when the socket is not connected or the send fails', async () => {
    expect(isWhatsAppReady(FX.tenantId)).toBe(false);
    expect(await sendWhatsAppMessage(FX.tenantId, '08123456789', 'x')).toBe(false);
    const { sock } = fakeSocket({ fail: true });
    Object.assign(waEngine, { status: 'connected', sock });
    expect(await sendWhatsAppMessage(FX.tenantId, '08123456789', 'x')).toBe(false);
  });

  it('runs blasts through the socket too', async () => {
    const { sock, calls } = fakeSocket();
    Object.assign(waEngine, { status: 'connected', sock });
    createBlastJob({ tenantId: FX.tenantId, cohort: 'all', queue: queue(3), config: fast });
    await runBlastJob(FX.tenantId);
    expect(calls.filter((c) => c[0] === 'message').map((c) => c[2])).toEqual(['Halo 0', 'Halo 1', 'Halo 2']);
  });

  it('reconnects a saved session at server start, and only then', async () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'lnb-wa-'));
    vi.stubEnv('WHATSAPP_SESSION_DIR', root);
    const start = vi.fn(async () => {});
    try {
      expect(await autoStartWhatsAppEngines({ start })).toEqual([]);
      const dir = whatsappSessionDir(FX.tenantId);
      fs.mkdirSync(dir, { recursive: true });
      fs.writeFileSync(path.join(dir, 'creds.json'), '{}');
      expect(hasSavedWhatsAppSession(dir)).toBe(true);
      await prisma.tenant.update({ where: { id: FX.tenantId }, data: { waGatewayMode: 'cloud' } }); // the ISP chose the cloud gateway
      expect(await autoStartWhatsAppEngines({ start })).toEqual([]);
      await prisma.tenant.update({ where: { id: FX.tenantId }, data: { waGatewayMode: 'local' } });
      expect(await autoStartWhatsAppEngines({ start })).toEqual([FX.tenantId]);
      expect(start).toHaveBeenCalledTimes(1);
      expect(start).toHaveBeenCalledWith(FX.tenantId);
      vi.stubEnv('WHATSAPP_AUTOSTART', 'false');
      expect(await autoStartWhatsAppEngines({ start })).toEqual([]);
      expect(start).toHaveBeenCalledTimes(1);
    } finally {
      vi.unstubAllEnvs();
      fs.rmSync(root, { recursive: true, force: true });
    }
  });
});

describe('blast queue', () => {
  it('sends every target once', async () => {
    createBlastJob({ tenantId: FX.tenantId, cohort: 'all', queue: queue(4), config: fast });
    await runBlastJob(FX.tenantId);
    expect(sent.map((s) => s.message)).toEqual(['Halo 0', 'Halo 1', 'Halo 2', 'Halo 3']);
    expect(waEngine.blastJob).toMatchObject({ status: 'done', sentCount: 4, failedCount: 0 });
  });

  it('stops at the daily limit', async () => {
    createBlastJob({ tenantId: FX.tenantId, cohort: 'all', queue: queue(5), config: { ...fast, dailyLimit: 3 } });
    await runBlastJob(FX.tenantId);
    expect(sent).toHaveLength(3);
    expect(waEngine.blastJob!.status).toBe('paused');
    expect(waEngine.dailySentCount).toBe(3);
  });

  it('pausing and resuming during a delay never runs two sending loops', async () => {
    createBlastJob({ tenantId: FX.tenantId, cohort: 'all', queue: queue(6), config: { ...fast, minDelayMs: 40, maxDelayMs: 40 } });
    void runBlastJob(FX.tenantId);
    await sleep(15); // first message sent, loop asleep in its delay
    pauseBlastJob(FX.tenantId);
    resumeBlastJob(FX.tenantId);
    await waitDone();
    await sleep(100); // give an orphaned loop time to wake up
    expect(sent.map((s) => s.message)).toEqual(['Halo 0', 'Halo 1', 'Halo 2', 'Halo 3', 'Halo 4', 'Halo 5']);
  });

  it('clearing a running blast stops it', async () => {
    createBlastJob({ tenantId: FX.tenantId, cohort: 'all', queue: queue(10), config: { ...fast, minDelayMs: 30, maxDelayMs: 30 } });
    void runBlastJob(FX.tenantId);
    await sleep(10);
    waEngine.blastJob = null;
    await sleep(120);
    expect(sent.length).toBeLessThanOrEqual(1);
  });

  it('refuses a new blast while one is still active', async () => {
    createBlastJob({ tenantId: FX.tenantId, cohort: 'a', queue: queue(3), config: { ...fast, minDelayMs: 50, maxDelayMs: 50 } });
    void runBlastJob(FX.tenantId);
    expect(() => createBlastJob({ tenantId: FX.tenantId, cohort: 'b', queue: queue(1) })).toThrow(BlastBusyError);
  });

  it('resets the daily count at local (WIB) midnight, not UTC', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-12-01T18:00:00Z')); // 2 December 01:00 WIB, still 1 December in UTC
    waEngine.dailyCountResetDate = '2026-12-01';
    waEngine.dailySentCount = 200;
    createBlastJob({ tenantId: FX.tenantId, cohort: 'all', queue: queue(1), config: { ...fast, dailyLimit: 200 } });
    await runBlastJob(FX.tenantId);
    expect(sent).toHaveLength(1);
    expect(waEngine.dailyCountResetDate).toBe('2026-12-02');
  });
});

describe('blastConfigError', () => {
  it('accepts sensible anti-ban settings and rejects risky ones', () => {
    expect(blastConfigError(undefined)).toBeNull();
    expect(blastConfigError({ minDelayMs: 8000, maxDelayMs: 22000, batchSize: 5, batchCooldownMs: 120000, dailyLimit: 200 })).toBeNull();
    expect(blastConfigError({ minDelayMs: 0 })).toMatch(/Jeda minimum/);
    expect(blastConfigError({ minDelayMs: 20000, maxDelayMs: 10000 })).toMatch(/Jeda maksimum/);
    expect(blastConfigError({ dailyLimit: 50000 })).toMatch(/Batas harian/);
    expect(blastConfigError({ batchSize: 0 })).toMatch(/batch/);
    expect(blastConfigError('x')).toMatch(/tidak valid/);
  });
});
