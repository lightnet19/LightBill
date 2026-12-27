/**
 * Scan once, keep using: the saved WhatsApp login must survive a deliberate
 * disconnect, a restart, and a different working directory; only an explicit
 * "log out" or WhatsApp itself ending the link may delete it.
 */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { EventEmitter } from 'events';

const { sockets, makeSock } = vi.hoisted(() => {
  const sockets: Array<{ ev: { on: (e: string, f: (...a: unknown[]) => unknown) => void; emit: (e: string, ...a: unknown[]) => Promise<void> }; end: ReturnType<typeof vi.fn>; logout: ReturnType<typeof vi.fn>; user: { id: string } }> = [];
  const makeSock = vi.fn(() => {
    const em = new EventEmitter();
    const handlers: Record<string, Array<(...a: unknown[]) => unknown>> = {};
    const sock = {
      ev: {
        on: (e: string, f: (...a: unknown[]) => unknown) => { (handlers[e] ??= []).push(f); },
        emit: async (e: string, ...a: unknown[]) => { for (const f of handlers[e] ?? []) await f(...a); },
      },
      end: vi.fn(), logout: vi.fn(async () => {}), user: { id: '628111@s.whatsapp.net' }, em,
    };
    sockets.push(sock);
    return sock;
  });
  return { sockets, makeSock };
});

vi.mock('@whiskeysockets/baileys', async (orig) => {
  const actual = await orig<typeof import('@whiskeysockets/baileys')>();
  return {
    ...actual,
    default: makeSock,
    useMultiFileAuthState: vi.fn(async () => ({ state: {}, saveCreds: vi.fn() })),
    fetchLatestBaileysVersion: vi.fn(async () => ({ version: [2, 3000, 1] })),
    delay: async () => {},
  };
});

import fs from 'fs';
import os from 'os';
import path from 'path';
import {
  waEngine, whatsappSessionDir, hasSavedWhatsAppSession, startWhatsAppEngine,
  disconnectWhatsAppEngine, stopWhatsAppEngine,
} from '@/lib/whatsapp-engine';
import { DisconnectReason } from '@whiskeysockets/baileys';
import { call } from './helpers/request';
import { staffToken } from './helpers/auth';
import * as waApi from '@/app/api/whatsapp/route';

let dir: string;

beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wa-session-'));
  fs.writeFileSync(path.join(dir, 'creds.json'), '{}');
  vi.stubEnv('WHATSAPP_SESSION_DIR', dir);
  sockets.length = 0;
  makeSock.mockClear();
  Object.assign(waEngine, { sock: null, status: 'disconnected', manualStop: false, gatewayMode: 'local', blastJob: null, settingsLoaded: true });
});
afterEach(async () => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
  waEngine.sock = null;
  waEngine.status = 'disconnected';
  fs.rmSync(dir, { recursive: true, force: true });
});

const closeWith = async (code: number) => {
  const sock = sockets[sockets.length - 1];
  await sock.ev.emit('connection.update', { connection: 'close', lastDisconnect: { error: { output: { statusCode: code } } } });
};

describe('session location', () => {
  it('defaults to whatsapp_session in the working directory', () => {
    vi.stubEnv('WHATSAPP_SESSION_DIR', '');
    expect(whatsappSessionDir()).toBe(path.join(process.cwd(), 'whatsapp_session'));
  });

  it('can be moved outside the app folder, so a new release folder keeps the login', () => {
    expect(whatsappSessionDir()).toBe(dir);
    expect(hasSavedWhatsAppSession()).toBe(true);
    vi.stubEnv('WHATSAPP_SESSION_DIR', 'relative/wa');
    expect(whatsappSessionDir()).toBe(path.join(process.cwd(), 'relative/wa'));
  });
});

describe('disconnect on purpose', () => {
  it('keeps the saved login, does not log out of WhatsApp, and does not reconnect by itself', async () => {
    vi.useFakeTimers();
    await startWhatsAppEngine();
    const sock = sockets[0];
    waEngine.status = 'connected';

    await disconnectWhatsAppEngine();
    expect(sock.end).toHaveBeenCalled();
    expect(sock.logout).not.toHaveBeenCalled();
    expect(waEngine.status).toBe('disconnected');
    expect(waEngine.sock).toBeNull();

    await closeWith(DisconnectReason.connectionClosed); // what the library reports after end()
    await vi.advanceTimersByTimeAsync(10_000);
    expect(makeSock).toHaveBeenCalledTimes(1); // no automatic reconnect
    expect(hasSavedWhatsAppSession()).toBe(true);
  });

  it('connects again from the saved login, no QR needed', async () => {
    await startWhatsAppEngine();
    await disconnectWhatsAppEngine();
    expect(waEngine.manualStop).toBe(true);
    await startWhatsAppEngine();
    expect(waEngine.manualStop).toBe(false);
    expect(makeSock).toHaveBeenCalledTimes(2);
    expect(hasSavedWhatsAppSession()).toBe(true);
  });
});

describe('unexpected disconnects', () => {
  it('a dropped connection reconnects by itself and keeps the login', async () => {
    vi.useFakeTimers();
    await startWhatsAppEngine();
    await closeWith(DisconnectReason.connectionLost);
    await vi.advanceTimersByTimeAsync(4000);
    expect(makeSock).toHaveBeenCalledTimes(2);
    expect(hasSavedWhatsAppSession()).toBe(true);
  });

  it('WhatsApp ending the link deletes the login and asks for a new scan', async () => {
    vi.useFakeTimers();
    await startWhatsAppEngine();
    await closeWith(DisconnectReason.loggedOut);
    await vi.advanceTimersByTimeAsync(10_000);
    expect(makeSock).toHaveBeenCalledTimes(1);
    expect(hasSavedWhatsAppSession()).toBe(false);
    expect(waEngine.logs.join('\n')).toMatch(/pairing ulang/);
  });
});

describe('explicit log out', () => {
  it('logs out of WhatsApp and deletes the login', async () => {
    await startWhatsAppEngine();
    const sock = sockets[0];
    await stopWhatsAppEngine();
    expect(sock.logout).toHaveBeenCalled();
    expect(hasSavedWhatsAppSession()).toBe(false);
  });
});

describe('admin route', () => {
  const post = async (action: string, role: 'admin' | 'kasir') =>
    call(waApi.POST, '/api/whatsapp', { token: await staffToken(role), body: { action } });

  it('only people who manage messaging may disconnect, and the login stays', async () => {
    await startWhatsAppEngine();
    expect((await post('disconnect_local', 'kasir')).status).toBe(403);
    expect(sockets[0].end).not.toHaveBeenCalled();

    expect((await post('disconnect_local', 'admin')).status).toBe(200);
    expect(sockets[0].end).toHaveBeenCalled();
    expect(hasSavedWhatsAppSession()).toBe(true);
  });

  it('tells the page whether a saved login exists', async () => {
    const get = async () => (await call(waApi.GET, '/api/whatsapp', { token: await staffToken('admin') })).json.settings.localHasSavedSession;
    expect(await get()).toBe(true);
    fs.rmSync(dir, { recursive: true, force: true });
    expect(await get()).toBe(false);
  });
});
