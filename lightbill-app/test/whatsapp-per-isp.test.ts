/**
 * Every ISP has its own WhatsApp gateway: its own number, saved login, queue
 * and log, and it answers only its own customers. Notification emails carry
 * text, not markup.
 */
import { describe, it, expect, beforeEach, afterEach, afterAll, vi } from 'vitest';

const { sockets, makeSock } = vi.hoisted(() => {
  type H = (...a: unknown[]) => unknown;
  const sockets: Array<{ emit: (e: string, ...a: unknown[]) => Promise<void>; sent: string[] }> = [];
  const makeSock = () => {
    const handlers: Record<string, H[]> = {};
    const s = { emit: async (e: string, ...a: unknown[]) => { for (const f of handlers[e] ?? []) await f(...a); }, sent: [] as string[] };
    sockets.push(s);
    return {
      ev: { on: (e: string, f: H) => { (handlers[e] ??= []).push(f); } },
      end: () => {}, logout: async () => {}, user: { id: '628111@s.whatsapp.net' },
      sendPresenceUpdate: async () => {},
      sendMessage: async (_to: string, c: { text: string }) => { s.sent.push(c.text); return {}; },
    };
  };
  return { sockets, makeSock };
});
vi.mock('@whiskeysockets/baileys', async (orig) => ({
  ...(await orig<typeof import('@whiskeysockets/baileys')>()),
  default: makeSock,
  useMultiFileAuthState: async () => ({ state: {}, saveCreds: () => {} }),
  fetchLatestBaileysVersion: async () => ({ version: [2, 3000, 1] }),
  delay: async () => {},
}));
vi.mock('@/lib/email-engine', () => ({ sendEmail: vi.fn(async () => true) }));

import fs from 'fs';
import os from 'os';
import path from 'path';
import prisma from '@/lib/prisma';
import { signToken } from '@/lib/jwt';
import {
  adoptLegacySession, createBlastJob, getWaEngine, hasSavedWhatsAppSession, sendWhatsAppMessage,
  startWhatsAppEngine, stopWhatsAppEngine, whatsappSessionDir,
} from '@/lib/whatsapp-engine';
import { sendDirectNotification } from '@/lib/notification-service';
import { sendEmail } from '@/lib/email-engine';
import { call } from './helpers/request';
import { staffToken } from './helpers/auth';
import { FX } from './setup/fixtures';
import * as waApi from '@/app/api/whatsapp/route';

const OTHER = 'tenant-gw-other';
const otherToken = () => signToken({ id: `${OTHER}-owner`, tenantId: OTHER, role: 'owner', type: 'staff', ver: 0 });
const post = (token: string, body: Record<string, unknown>) => call(waApi.POST, '/api/whatsapp', { token, body });
type View = { settings: { apiKey?: string; localQrCode: string | null; localHasSavedSession: boolean }; localLogs: string[]; blastJob: unknown };
const view = async (token: string) => (await call(waApi.GET, '/api/whatsapp', { method: 'GET', token })).json as unknown as View;
const mine = () => getWaEngine(FX.tenantId);
const theirs = () => getWaEngine(OTHER);

let root: string;

const clean = (e: ReturnType<typeof getWaEngine>) =>
  Object.assign(e, { sock: null, status: 'disconnected', manualStop: false, gatewayMode: 'local', apiKey: '', qrCode: null, blastJob: null, settingsLoaded: true, botEnabled: true, logs: [] });

const saveLogin = (tenantId: string) => {
  fs.mkdirSync(whatsappSessionDir(tenantId), { recursive: true });
  fs.writeFileSync(path.join(whatsappSessionDir(tenantId), 'creds.json'), tenantId);
};

beforeEach(async () => {
  vi.clearAllMocks();
  sockets.length = 0;
  root = fs.mkdtempSync(path.join(os.tmpdir(), 'wa-isp-'));
  vi.stubEnv('WHATSAPP_SESSION_DIR', root);
  await prisma.tenant.upsert({ where: { id: OTHER }, update: {}, create: { id: OTHER, name: 'ISP Kedua', slug: OTHER } });
  await prisma.staff.upsert({
    where: { id: `${OTHER}-owner` }, update: {},
    create: { id: `${OTHER}-owner`, tenantId: OTHER, name: 'Pemilik Kedua', username: `${OTHER}-owner`, passwordHash: 'x', role: 'owner' },
  });
  clean(mine());
  clean(theirs());
});

afterEach(() => {
  clean(mine());
  clean(theirs());
  mine().settingsLoaded = false;
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  fs.rmSync(root, { recursive: true, force: true });
});

afterAll(async () => {
  await prisma.staff.deleteMany({ where: { tenantId: OTHER } });
  await prisma.activityLog.deleteMany({ where: { tenantId: OTHER } });
  await prisma.tenant.deleteMany({ where: { id: OTHER } });
});

describe('one gateway per ISP', () => {
  it('shows each ISP only its own key, QR code, logs and blast', async () => {
    Object.assign(mine(), { apiKey: 'kunci-isp-pertama', qrCode: 'qr-isp-pertama', logs: ['log ISP pertama'] });
    createBlastJob({ tenantId: FX.tenantId, cohort: 'all', queue: [{ phone: '628999', message: 'x' }] });
    const seen = await view(await otherToken());
    expect(seen.settings.apiKey).toBe('');
    expect(seen.settings.localQrCode).toBeNull();
    expect(seen.localLogs.join()).not.toContain('pertama');
    expect(seen.blastJob).toBeNull();
    expect((await view(await staffToken('owner'))).settings.apiKey).toBe('kunci-isp-pertama');
  });

  it('keeps one ISP\'s settings, controls and queue away from another', async () => {
    mine().apiKey = 'kunci-isp-pertama';
    saveLogin(FX.tenantId);
    saveLogin(OTHER);
    const job = createBlastJob({ tenantId: FX.tenantId, cohort: 'all', queue: [{ phone: '628999', message: 'x' }] });

    const token = await otherToken();
    expect((await post(token, { action: 'save_settings', settings: { gatewayMode: 'cloud', apiKey: 'kunci-isp-kedua' } })).status).toBe(200);
    expect((await post(token, { action: 'blast_clear' })).status).toBe(200);
    expect((await post(token, { action: 'stop_local' })).status).toBe(200);

    expect(mine()).toMatchObject({ apiKey: 'kunci-isp-pertama', gatewayMode: 'local', blastJob: job });
    expect(theirs()).toMatchObject({ apiKey: 'kunci-isp-kedua', gatewayMode: 'cloud' });
    expect(hasSavedWhatsAppSession(whatsappSessionDir(FX.tenantId))).toBe(true);
    expect(hasSavedWhatsAppSession(whatsappSessionDir(OTHER))).toBe(false);
    await prisma.tenant.update({ where: { id: OTHER }, data: { waGatewayMode: 'local', waApiKey: null } });
  });

  it('sends through the sender\'s own gateway', async () => {
    const keys: (string | null)[] = [];
    vi.stubGlobal('fetch', vi.fn(async (_url: string, init?: RequestInit) => {
      keys.push(new Headers(init?.headers).get('authorization'));
      return new Response(JSON.stringify({ status: true }));
    }));
    Object.assign(mine(), { gatewayMode: 'cloud', apiKey: 'kunci-1' });
    Object.assign(theirs(), { gatewayMode: 'cloud', apiKey: 'kunci-2' });
    await sendWhatsAppMessage(FX.tenantId, '08123456789', 'a');
    await sendWhatsAppMessage(OTHER, '08123456789', 'b');
    expect(keys).toEqual(['kunci-1', 'kunci-2']);
  });

  it('answers on an ISP\'s number only with that ISP\'s customers', async () => {
    const customer = (await prisma.customer.findUnique({ where: { id: FX.customerActive } }))!;
    await startWhatsAppEngine(OTHER);
    await sockets[0].emit('messages.upsert', {
      type: 'notify',
      messages: [{ key: { fromMe: false, id: 'm', remoteJid: `62${customer.phone!.replace(/\D/g, '').slice(1)}@s.whatsapp.net` }, message: { conversation: 'tagihan' } }],
    });
    expect(sockets[0].sent).toHaveLength(1);
    expect(sockets[0].sent[0]).toContain('belum terdaftar');
    await stopWhatsAppEngine(OTHER);
  });
});

describe('login saved by an older version', () => {
  const legacy = () => {
    fs.writeFileSync(path.join(root, 'creds.json'), 'lama');
    fs.writeFileSync(path.join(root, 'pre-key-1.json'), 'k');
  };

  it('moves to the ISP that had the shared gateway, without a new scan', async () => {
    legacy();
    await adoptLegacySession();
    expect(fs.readFileSync(path.join(whatsappSessionDir(FX.tenantId), 'creds.json'), 'utf8')).toBe('lama');
    expect(fs.existsSync(path.join(whatsappSessionDir(FX.tenantId), 'pre-key-1.json'))).toBe(true);
    expect(fs.existsSync(path.join(root, 'creds.json'))).toBe(false);
  });

  it('can be assigned to another ISP by name, and never to a misspelt one', async () => {
    legacy();
    vi.stubEnv('WHATSAPP_GATEWAY_TENANT', 'salah-ketik');
    await adoptLegacySession();
    expect(fs.existsSync(path.join(root, 'creds.json'))).toBe(true);
    vi.stubEnv('WHATSAPP_GATEWAY_TENANT', OTHER);
    await adoptLegacySession();
    expect(hasSavedWhatsAppSession(whatsappSessionDir(OTHER))).toBe(true);
  });

  it('does not overwrite a login the ISP already has', async () => {
    legacy();
    saveLogin(FX.tenantId);
    await adoptLegacySession();
    expect(fs.readFileSync(path.join(whatsappSessionDir(FX.tenantId), 'creds.json'), 'utf8')).toBe(FX.tenantId);
  });
});

describe('notification email', () => {
  it('shows typed markup as text', async () => {
    await prisma.tenant.update({ where: { id: OTHER }, data: { emailProvider: 'resend' } });
    await sendDirectNotification(OTHER, { email: 'staf@example.com' }, { subject: 's', text: 'Nama: <a href="x">klik</a>\nbaris' });
    expect(vi.mocked(sendEmail).mock.calls[0][0].html).toBe('Nama: &lt;a href="x"&gt;klik&lt;/a&gt;<br/>baris');
  });
});
