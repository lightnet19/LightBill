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
  getWaEngine, whatsappSessionDir, hasSavedWhatsAppSession, startWhatsAppEngine,
  disconnectWhatsAppEngine, stopWhatsAppEngine,
} from '@/lib/whatsapp-engine';
import { DisconnectReason } from '@whiskeysockets/baileys';
import { call } from './helpers/request';
import { staffToken } from './helpers/auth';
import * as waApi from '@/app/api/whatsapp/route';
import { FX } from './setup/fixtures';
const waEngine = getWaEngine(FX.tenantId);

let dir: string;

beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wa-session-'));
  vi.stubEnv('WHATSAPP_SESSION_DIR', dir);
  fs.mkdirSync(path.join(dir, FX.tenantId));
  fs.writeFileSync(path.join(dir, FX.tenantId, 'creds.json'), '{}');
  sockets.length = 0;
  makeSock.mockClear();
  Object.assign(waEngine, { sock: null, status: 'disconnected', gatewayMode: 'local', blastJob: null, settingsLoaded: true });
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
  it('defaults to a folder per ISP under whatsapp_session in the working directory', () => {
    vi.stubEnv('WHATSAPP_SESSION_DIR', '');
    expect(whatsappSessionDir(FX.tenantId)).toBe(path.join(process.cwd(), 'whatsapp_session', FX.tenantId));
  });

  it('can be moved outside the app folder, so a new release folder keeps the login', () => {
    expect(whatsappSessionDir(FX.tenantId)).toBe(path.join(dir, FX.tenantId));
    expect(hasSavedWhatsAppSession(whatsappSessionDir(FX.tenantId))).toBe(true);
    vi.stubEnv('WHATSAPP_SESSION_DIR', 'relative/wa');
    expect(whatsappSessionDir(FX.tenantId)).toBe(path.join(process.cwd(), 'relative/wa', FX.tenantId));
  });

  it('refuses an id that would leave the session folder', () => {
    expect(() => whatsappSessionDir('../x')).toThrow();
  });
});

describe('disconnect on purpose', () => {
  it('keeps the saved login, does not log out of WhatsApp, and does not reconnect by itself', async () => {
    vi.useFakeTimers();
    await startWhatsAppEngine(FX.tenantId);
    const sock = sockets[0];
    waEngine.status = 'connected';

    await disconnectWhatsAppEngine(FX.tenantId);
    expect(sock.end).toHaveBeenCalled();
    expect(sock.logout).not.toHaveBeenCalled();
    expect(waEngine.status).toBe('disconnected');
    expect(waEngine.sock).toBeNull();

    await closeWith(DisconnectReason.connectionClosed); // what the library reports after end()
    await vi.advanceTimersByTimeAsync(10_000);
    expect(makeSock).toHaveBeenCalledTimes(1); // no automatic reconnect
    expect(hasSavedWhatsAppSession(whatsappSessionDir(FX.tenantId))).toBe(true);
  });

  it('connects again from the saved login, no QR needed', async () => {
    await startWhatsAppEngine(FX.tenantId);
    await disconnectWhatsAppEngine(FX.tenantId);
    await startWhatsAppEngine(FX.tenantId);
    expect(makeSock).toHaveBeenCalledTimes(2);
    expect(hasSavedWhatsAppSession(whatsappSessionDir(FX.tenantId))).toBe(true);
  });
});

describe('a login used elsewhere, or refused', () => {
  it.each([DisconnectReason.connectionReplaced, DisconnectReason.forbidden])('stops instead of reconnecting (%i), and keeps the login', async (code) => {
    vi.useFakeTimers();
    await startWhatsAppEngine(FX.tenantId);
    await closeWith(code);
    await vi.advanceTimersByTimeAsync(10_000);
    expect(makeSock).toHaveBeenCalledTimes(1);
    expect(waEngine.status).toBe('disconnected');
    expect(hasSavedWhatsAppSession(whatsappSessionDir(FX.tenantId))).toBe(true);
    await startWhatsAppEngine(FX.tenantId); // staff press Start
    expect(makeSock).toHaveBeenCalledTimes(2);
  });

  it('still reconnects after an ordinary loss', async () => {
    vi.useFakeTimers();
    await startWhatsAppEngine(FX.tenantId);
    await closeWith(DisconnectReason.connectionLost);
    await vi.advanceTimersByTimeAsync(3_000);
    await vi.waitFor(() => expect(makeSock).toHaveBeenCalledTimes(2));
  });
});

describe('staff decide while a connection is changing', () => {
  it('a disconnect during the reconnect pause is respected', async () => {
    vi.useFakeTimers();
    await startWhatsAppEngine(FX.tenantId);
    await closeWith(DisconnectReason.connectionLost); // reconnects in 3 seconds
    await disconnectWhatsAppEngine(FX.tenantId);
    await vi.advanceTimersByTimeAsync(10_000);
    expect(makeSock).toHaveBeenCalledTimes(1);
    expect(waEngine.status).toBe('disconnected');
  });

  it('a log-out during the reconnect pause does not start a new pairing', async () => {
    vi.useFakeTimers();
    await startWhatsAppEngine(FX.tenantId);
    await closeWith(DisconnectReason.connectionLost);
    await stopWhatsAppEngine(FX.tenantId);
    await vi.advanceTimersByTimeAsync(10_000);
    expect(makeSock).toHaveBeenCalledTimes(1);
  });

  it('a disconnect while the engine is still starting is respected', async () => {
    const starting = startWhatsAppEngine(FX.tenantId);
    await disconnectWhatsAppEngine(FX.tenantId);
    await starting;
    expect(makeSock).not.toHaveBeenCalled();
    expect(waEngine.status).toBe('disconnected');
  });

  it('the late end of an old connection leaves the new one alone', async () => {
    vi.useFakeTimers();
    await startWhatsAppEngine(FX.tenantId);
    await disconnectWhatsAppEngine(FX.tenantId);
    await startWhatsAppEngine(FX.tenantId);
    await sockets[1].ev.emit('connection.update', { connection: 'open' });
    await sockets[0].ev.emit('connection.update', { connection: 'close', lastDisconnect: { error: { output: { statusCode: DisconnectReason.connectionClosed } } } });
    await vi.advanceTimersByTimeAsync(10_000);
    expect(waEngine.status).toBe('connected');
    expect(waEngine.sock).toBe(sockets[1]);
    expect(makeSock).toHaveBeenCalledTimes(2);
  });
});

describe('unexpected disconnects', () => {
  it('a dropped connection reconnects by itself and keeps the login', async () => {
    vi.useFakeTimers();
    await startWhatsAppEngine(FX.tenantId);
    await closeWith(DisconnectReason.connectionLost);
    await vi.advanceTimersByTimeAsync(4000);
    expect(makeSock).toHaveBeenCalledTimes(2);
    expect(hasSavedWhatsAppSession(whatsappSessionDir(FX.tenantId))).toBe(true);
  });

  it('WhatsApp ending the link deletes the login and asks for a new scan', async () => {
    vi.useFakeTimers();
    await startWhatsAppEngine(FX.tenantId);
    await closeWith(DisconnectReason.loggedOut);
    await vi.advanceTimersByTimeAsync(10_000);
    expect(makeSock).toHaveBeenCalledTimes(1);
    expect(hasSavedWhatsAppSession(whatsappSessionDir(FX.tenantId))).toBe(false);
    expect(waEngine.logs.join('\n')).toMatch(/pairing ulang/);
  });
});

describe('explicit log out', () => {
  it('logs out of WhatsApp and deletes the login', async () => {
    await startWhatsAppEngine(FX.tenantId);
    const sock = sockets[0];
    await stopWhatsAppEngine(FX.tenantId);
    expect(sock.logout).toHaveBeenCalled();
    expect(hasSavedWhatsAppSession(whatsappSessionDir(FX.tenantId))).toBe(false);
  });
});

describe('admin route', () => {
  const post = async (action: string, role: 'admin' | 'kasir') =>
    call(waApi.POST, '/api/whatsapp', { token: await staffToken(role), body: { action } });

  it('only people who manage messaging may disconnect, and the login stays', async () => {
    await startWhatsAppEngine(FX.tenantId);
    expect((await post('disconnect_local', 'kasir')).status).toBe(403);
    expect(sockets[0].end).not.toHaveBeenCalled();

    expect((await post('disconnect_local', 'admin')).status).toBe(200);
    expect(sockets[0].end).toHaveBeenCalled();
    expect(hasSavedWhatsAppSession(whatsappSessionDir(FX.tenantId))).toBe(true);
  });

  it('tells the page whether a saved login exists', async () => {
    const get = async () => (await call(waApi.GET, '/api/whatsapp', { token: await staffToken('admin') })).json.settings.localHasSavedSession;
    expect(await get()).toBe(true);
    fs.rmSync(dir, { recursive: true, force: true });
    expect(await get()).toBe(false);
  });
});
