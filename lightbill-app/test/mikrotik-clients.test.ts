/**
 * MikroTik clients against simulated routers.
 *
 * - RouterOSv7Client: a fake REST API with RouterOS semantics (PUT adds,
 *   PATCH updates, DELETE removes, ?name= filters, POST on a menu is "no
 *   such command"), per help.mikrotik.com "REST API".
 * - RouterOSApiNativeClient and the PHP bridge (public/bridge.php run under
 *   `php -S`): a fake RouterOS API server speaking the binary protocol.
 * - MultiChannelRouterClient: fallback order, and no silent simulation.
 */
import { execSync, spawn, type ChildProcess } from 'child_process';
import fs from 'fs';
import path from 'path';
import net from 'net';
import { describe, it, expect, beforeAll, beforeEach, afterAll, afterEach, vi } from 'vitest';
import type { Router } from '@prisma/client';
import {
  RouterOSv7Client, RouterOSApiNativeClient, RouterOSv6BridgeClient, MultiChannelRouterClient,
  RouterUnavailableError, findCustomerQueue, type RouterClient,
} from '@/lib/mikrotik';
import { startFakeRouterOS, type FakeRouterOS, type RosRecord } from './helpers/fake-routeros';

const router = (over: Partial<Router> = {}) => ({
  id: 'r1', tenantId: 't1', name: 'RB-Pusat', host: '10.0.0.1', port: 443, username: 'admin', password: 'secret',
  version: 'v7', bridgeUrl: null, ...over,
}) as Router;

/* ------------------------------------------------------------- REST v7 */

function fakeRest() {
  const menus = new Map<string, RosRecord[]>();
  const calls: { method: string; path: string; body?: Record<string, unknown> }[] = [];
  let nextId = 1;
  const json = (status: number, body: unknown) => new Response(body === undefined ? null : JSON.stringify(body), { status });
  const fetchMock = vi.fn(async (input: string | URL, init?: RequestInit) => {
    const url = new URL(String(input));
    const method = init?.method ?? 'GET';
    const body = init?.body ? JSON.parse(String(init.body)) : undefined;
    const p = url.pathname.replace(/^\/rest/, '');
    calls.push({ method, path: p + url.search, body });
    if (new Headers(init?.headers).get('authorization') !== `Basic ${Buffer.from('admin:secret').toString('base64')}`) {
      return json(401, { error: 401, message: 'Unauthorized' });
    }
    if (p === '/interface/monitor-traffic' && method === 'POST') {
      return json(200, [{ name: body.interface, 'rx-bits-per-second': '12000000', 'tx-bits-per-second': '3000000' }]);
    }
    const m = p.match(/^(\/[^*]+?)(?:\/(\*[0-9A-F]+))?$/);
    if (!m) return json(404, { error: 404, message: 'Not Found' });
    const [, menuPath, id] = m;
    if (!menus.has(menuPath)) menus.set(menuPath, []);
    const items = menus.get(menuPath)!;
    if (method === 'GET' && !id) {
      const filters = [...url.searchParams.entries()];
      return json(200, items.filter((r) => filters.every(([k, v]) => r[k] === v)));
    }
    if (method === 'PUT' && !id) {
      if (menuPath === '/ppp/secret' && items.some((r) => r.name === body.name)) {
        return json(400, { error: 400, message: 'Bad Request', detail: 'failure: secret with the same name already exists' });
      }
      const rec = { '.id': `*${(nextId++).toString(16).toUpperCase()}`, ...body } as RosRecord;
      items.push(rec);
      return json(201, rec);
    }
    if (method === 'POST' && !id) return json(400, { error: 400, message: 'Bad Request', detail: 'no such command' });
    const idx = items.findIndex((r) => r['.id'] === id);
    if (idx < 0) return json(404, { error: 404, message: 'Not Found', detail: 'no such item' });
    if (method === 'PATCH') { Object.assign(items[idx], body); return json(200, items[idx]); }
    if (method === 'DELETE') { items.splice(idx, 1); return json(204, undefined); }
    return json(400, { error: 400, message: 'Bad Request' });
  });
  return { menus, calls, fetchMock };
}

describe('RouterOS v7 REST client', () => {
  afterEach(() => vi.unstubAllGlobals());
  const setup = () => {
    const rest = fakeRest();
    vi.stubGlobal('fetch', rest.fetchMock);
    return { rest, client: new RouterOSv7Client(router() as never) };
  };

  it('creates a PPPoE secret with PUT and string booleans', async () => {
    const { rest, client } = setup();
    expect(await client.createPPPoESecret({ name: 'budi', password: 'p4ss', service: 'pppoe', profile: '20M', disabled: false })).toBe(true);
    expect(rest.calls[0]).toMatchObject({ method: 'PUT', path: '/ppp/secret', body: { name: 'budi', disabled: 'false' } });
    expect(rest.menus.get('/ppp/secret')).toHaveLength(1);
  });

  it('isolates and restores a customer by name (PATCH on the record id)', async () => {
    const { rest, client } = setup();
    await client.createPPPoESecret({ name: 'budi', password: 'p', service: 'pppoe', profile: '20M', disabled: false });
    await client.createPPPoESecret({ name: 'budiman', password: 'p', service: 'pppoe', profile: '20M', disabled: false });
    await client.updatePPPoESecret('budi', { disabled: true, profile: 'isolir' });
    const [budi, budiman] = rest.menus.get('/ppp/secret')!;
    expect(budi).toMatchObject({ disabled: 'true', profile: 'isolir' });
    expect(budiman).toMatchObject({ profile: '20M', disabled: 'false' });
    expect((await client.getPPPoESecrets()).find((s) => s.name === 'budi')?.disabled).toBe(true);
  });

  it('deletes a secret and treats a missing one as already deleted', async () => {
    const { rest, client } = setup();
    await client.createPPPoESecret({ name: 'budi', password: 'p', service: 'pppoe', profile: '20M', disabled: false });
    expect(await client.deletePPPoESecret('budi')).toBe(true);
    expect(await client.deletePPPoESecret('budi')).toBe(true);
    expect(rest.menus.get('/ppp/secret')).toHaveLength(0);
  });

  it('reports a rejected create as a failure', async () => {
    const { client } = setup();
    await client.createPPPoESecret({ name: 'budi', password: 'p', service: 'pppoe', profile: '20M', disabled: false });
    expect(await client.createPPPoESecret({ name: 'budi', password: 'p', service: 'pppoe', profile: '20M', disabled: false })).toBe(false);
  });

  it('creates hotspot vouchers with PUT, including the data quota', async () => {
    const { rest, client } = setup();
    expect(await client.createHotspotUser({ name: 'VC123', password: 'VC123', profile: '1hari', limitBytesTotal: 2 * 1024 ** 3 })).toBe(true);
    expect(rest.calls[0]).toMatchObject({ method: 'PUT', path: '/ip/hotspot/user', body: { 'limit-bytes-total': String(2 * 1024 ** 3) } });
  });

  it('changes only the queue of the given customer', async () => {
    const { rest, client } = setup();
    rest.menus.set('/queue/simple', [
      { '.id': '*A', name: '<pppoe-budiman>', 'max-limit': '10M/10M' },
      { '.id': '*B', name: '<pppoe-budi>', 'max-limit': '10M/10M' },
    ]);
    expect(await client.changeSimpleQueueSpeed('budi', '20M/20M')).toBe(true);
    expect(rest.menus.get('/queue/simple')!.map((q) => q['max-limit'])).toEqual(['10M/10M', '20M/20M']);
    expect(await client.changeSimpleQueueSpeed('budia', '5M/5M')).toBe(false);
  });

  it('reads interface traffic with monitor-traffic once', async () => {
    const { rest, client } = setup();
    expect(await client.getInterfaceTraffic('ether1')).toEqual({ rx: 12000000, tx: 3000000 });
    expect(rest.calls[0]).toMatchObject({ method: 'POST', path: '/interface/monitor-traffic', body: { interface: 'ether1', once: '' } });
  });

  it('kicks the active session of a customer', async () => {
    const { rest, client } = setup();
    rest.menus.set('/ppp/active', [{ '.id': '*9', name: 'budi', address: '10.10.0.5', 'bytes-in': '9007199254740993' }]);
    expect((await client.getPPPoEActiveConnections())[0].bytesIn).toBe(BigInt('9007199254740993'));
    expect(await client.removePPPoEActiveConnection('budi')).toBe(true);
    expect(rest.menus.get('/ppp/active')).toHaveLength(0);
    rest.menus.set('/ppp/active', [{ '.id': '*A', name: 'budi' }, { '.id': '*B', name: 'budi' }, { '.id': '*C', name: 'budiman' }]);
    expect(await client.removePPPoEActiveConnection('budi')).toBe(true);
    expect(rest.menus.get('/ppp/active')!.map((r) => r.name)).toEqual(['budiman']);
  });
});

/* ------------------------------------------------- native API + bridge */

describe('RouterOS API native client', () => {
  let ros: FakeRouterOS;
  beforeAll(async () => { ros = await startFakeRouterOS(); });
  afterAll(async () => { await ros.close(); });
  const client = () => new RouterOSApiNativeClient({ host: '127.0.0.1', port: ros.port, username: 'admin', password: 'secret', timeout: 5 });

  it('logs in and manages a PPPoE secret end to end', async () => {
    const c = client();
    expect(await c.ping()).toBe(true);
    await c.createPPPoESecret({ name: 'budi', password: 'p4ss', service: 'pppoe', profile: '20M', disabled: false });
    await c.updatePPPoESecret('budi', { disabled: true, profile: 'isolir' });
    expect(ros.menus.get('/ppp/secret')![0]).toMatchObject({ name: 'budi', disabled: 'yes', profile: 'isolir' });
    await c.deletePPPoESecret('budi');
    expect(ros.menus.get('/ppp/secret')).toHaveLength(0);
  });

  it('refuses a wrong password', async () => {
    const c = new RouterOSApiNativeClient({ host: '127.0.0.1', port: ros.port, username: 'admin', password: 'wrong', timeout: 5 });
    expect(await c.ping()).toBe(false);
  });

  it('changes only the queue of the given customer', async () => {
    ros.menus.set('/queue/simple', [
      { '.id': '*A', name: '<pppoe-budiman>', 'max-limit': '10M/10M' },
      { '.id': '*B', name: '<pppoe-budi>', 'max-limit': '10M/10M' },
    ]);
    expect(await client().changeSimpleQueueSpeed('budi', '20M/20M')).toBe(true);
    expect(ros.menus.get('/queue/simple')!.map((q) => q['max-limit'])).toEqual(['10M/10M', '20M/20M']);
  });

  it('reads traffic and kicks a hotspot session', async () => {
    ros.traffic.ether1 = { rx: 5000, tx: 7000 };
    expect(await client().getInterfaceTraffic('ether1')).toEqual({ rx: 5000, tx: 7000 });
    ros.menus.set('/ip/hotspot/active', [{ '.id': '*5', user: 'VC123' }]);
    expect(await client().removeHotspotActiveConnection('VC123')).toBe(true);
    expect(ros.menus.get('/ip/hotspot/active')).toHaveLength(0);
  });
});

describe('RouterOS API native client, newer firmware and lost connections', () => {
  const at = (port: number) => new RouterOSApiNativeClient({ host: '127.0.0.1', port, username: 'admin', password: 'secret', timeout: 2 });

  it('takes "!empty" (RouterOS 7.18+) as no results', async () => {
    const ros = await startFakeRouterOS({ empty: true });
    try {
      expect(await at(ros.port).removePPPoEActiveConnection('budi')).toBe(true);
      expect(await at(ros.port).getPPPoESecrets()).toEqual([]);
      await expect(at(ros.port).updatePPPoESecret('budi', { disabled: true })).rejects.toThrow('tidak ditemukan');
    } finally { await ros.close(); }
  }, 8000);

  it('fails instead of waiting for ever when the connection drops after login', async () => {
    const ros = await startFakeRouterOS({ dieOn: '/ppp/active/print' });
    try {
      await expect(at(ros.port).removePPPoEActiveConnection('budi')).rejects.toThrow();
    } finally { await ros.close(); }
  }, 8000);

  it('ends every session of an account that is connected twice', async () => {
    const ros = await startFakeRouterOS();
    const twice = (field: string) => [{ '.id': '*1', [field]: 'budi' }, { '.id': '*2', [field]: 'budi' }, { '.id': '*3', [field]: 'budiman' }];
    ros.menus.set('/ppp/active', twice('name'));
    ros.menus.set('/ip/hotspot/active', twice('user'));
    try {
      await at(ros.port).removePPPoEActiveConnection('budi');
      await at(ros.port).removeHotspotActiveConnection('budi');
      expect(ros.menus.get('/ppp/active')!.map((r) => r.name)).toEqual(['budiman']);
      expect(ros.menus.get('/ip/hotspot/active')!.map((r) => r.user)).toEqual(['budiman']);
    } finally { await ros.close(); }
  });
});

const hasPhp = (() => { try { execSync('php -v', { stdio: 'ignore' }); return true; } catch { return false; } })();
const TOKEN = 'b'.repeat(48);

// Locally skipped without php; in CI (ubuntu runners ship PHP) it must run.
describe.skipIf(!hasPhp && !process.env.CI)('PHP bridge (public/bridge.php) for RouterOS v6', () => {
  let ros: FakeRouterOS;
  let php: ChildProcess;
  let base: string;

  beforeAll(async () => {
    ros = await startFakeRouterOS();
    const port = await new Promise<number>((resolve) => {
      const s = net.createServer().listen(0, '127.0.0.1', () => { const p = (s.address() as net.AddressInfo).port; s.close(() => resolve(p)); });
    });
    php = spawn('php', ['-S', `127.0.0.1:${port}`, '-t', path.resolve(__dirname, '../public')], {
      env: { ...process.env, LIGHTBILL_BRIDGE_TOKEN: TOKEN }, stdio: 'ignore',
    });
    base = `http://127.0.0.1:${port}/bridge.php`;
    for (let i = 0; i < 50; i++) {
      try { await fetch(base, { method: 'POST' }); break; } catch { await new Promise((r) => setTimeout(r, 100)); }
    }
  }, 20_000);
  afterAll(async () => { php?.kill(); await ros.close(); });
  beforeEach(() => ros.menus.clear()); // each test starts with an empty router

  const client = (token = TOKEN) =>
    new RouterOSv6BridgeClient(router({ version: 'v6', host: '127.0.0.1', port: ros.port, bridgeUrl: `${base}?token=${token}` }));

  it('rejects requests without the bridge token', async () => {
    const res = await fetch(base, { method: 'POST', body: JSON.stringify({ router: { host: '127.0.0.1', username: 'admin' }, action: 'ping' }) });
    expect(res.status).toBe(401);
    expect(await client('x'.repeat(48)).ping()).toBe(false);
  });

  it('adds, isolates and removes a PPPoE secret on the router', async () => {
    const c = client();
    expect(await c.ping()).toBe(true);
    await c.createPPPoESecret({ name: 'budi', password: 'p4ss', service: 'pppoe', profile: '20M', disabled: false });
    expect(ros.menus.get('/ppp/secret')![0]).toMatchObject({ name: 'budi', profile: '20M', disabled: 'false' });
    await c.updatePPPoESecret('budi', { disabled: true });
    expect(ros.menus.get('/ppp/secret')![0].disabled).toBe('true');
    await c.deletePPPoESecret('budi');
    expect(ros.menus.get('/ppp/secret')).toHaveLength(0);
  });

  it('reports an error the router returns (!trap)', async () => {
    const c = client();
    await c.createPPPoESecret({ name: 'andi', password: 'p', service: 'pppoe', profile: '20M', disabled: false });
    await expect(c.createPPPoESecret({ name: 'andi', password: 'p', service: 'pppoe', profile: '20M', disabled: false })).rejects.toThrow(/already exists/);
    expect((await c.getPPPoESecrets()).map((x) => x.name)).toEqual(['andi']);
  });

  it('runs every bridge action the client uses', async () => {
    const c = client();
    ros.traffic.ether1 = { rx: 1000, tx: 2000 };
    expect(await c.getInterfaceTraffic('ether1')).toEqual({ rx: 1000, tx: 2000 });
    ros.menus.set('/queue/simple', [{ '.id': '*A', name: '<pppoe-budi>', 'max-limit': '10M/10M' }]);
    expect(await c.changeSimpleQueueSpeed('budi', '20M/20M')).toBe(true);
    expect(ros.menus.get('/queue/simple')![0]['max-limit']).toBe('20M/20M');
    ros.menus.set('/ip/hotspot/active', [{ '.id': '*5', user: 'VC1' }, { '.id': '*6', user: 'VC1' }]);
    expect(await c.removeHotspotActiveConnection('VC1')).toBe(true);
    expect(ros.menus.get('/ip/hotspot/active')).toHaveLength(0);
    ros.menus.set('/ip/pool', [{ '.id': '*1', name: 'pool1', ranges: '10.10.0.2-10.10.0.11' }]);
    ros.menus.set('/ppp/active', [{ '.id': '*2', name: 'budi', address: '10.10.0.5' }]);
    expect(await c.getIpPools()).toEqual([{ name: 'pool1', ranges: '10.10.0.2-10.10.0.11', total: 10, used: 1, free: 9, utilization: 10 }]);
  });
});

describe('bridge contract', () => {
  it('every action the v6 client sends exists in bridge.php', () => {
    const ts = fs.readFileSync(path.resolve(__dirname, '../src/lib/mikrotik.ts'), 'utf8');
    const php = fs.readFileSync(path.resolve(__dirname, '../public/bridge.php'), 'utf8');
    const used = new Set([...ts.matchAll(/postBridge\('([a-z_]+)'/g)].map((m) => m[1]));
    const handled = new Set([...php.matchAll(/case '([a-z_]+)':/g)].map((m) => m[1]));
    expect([...used].filter((a) => !handled.has(a))).toEqual([]);
    expect(used.size).toBeGreaterThan(10);
  });
});

/* -------------------------------------------------------- multichannel */

describe('MultiChannelRouterClient', () => {
  const failing = (msg: string): RouterClient => new Proxy({}, {
    get: (_t, prop) => (prop === 'ping' ? async () => false : async () => { throw new Error(msg); }),
  }) as RouterClient;
  const working = (): RouterClient => new Proxy({}, {
    get: (_t, prop) => (prop === 'ping' ? async () => true : async () => 'ok'),
  }) as RouterClient;

  it('uses the next channel when one fails', async () => {
    const c = new MultiChannelRouterClient(router() as never, [failing('local down'), working()]);
    expect(await c.updatePPPoESecret('budi', { disabled: true })).toBe('ok');
    expect(await c.ping()).toBe(true);
  });

  it('fails instead of answering from the simulator when every channel fails', async () => {
    const c = new MultiChannelRouterClient(router() as never, [failing('connect ETIMEDOUT'), failing('tunnel 502')]);
    await expect(c.updatePPPoESecret('budi', { disabled: true })).rejects.toThrow(RouterUnavailableError);
    await expect(c.getPPPoESecrets()).rejects.toThrow(/tunnel 502/);
    expect(await c.ping()).toBe(false);
  });

  it('explains a missing channel configuration', async () => {
    const c = new MultiChannelRouterClient(router() as never, [], "mode 'vpn' dipilih tetapi host VPN belum diisi");
    await expect(c.getSystemResource()).rejects.toThrow(/host VPN belum diisi/);
  });
});

describe('findCustomerQueue', () => {
  it('matches the exact name or the PPPoE dynamic queue, never a prefix', () => {
    const qs = [{ name: '<pppoe-budiman>' }, { name: 'andi' }, { name: '<pppoe-budi>' }];
    expect(findCustomerQueue(qs, 'budi')).toBe(qs[2]);
    expect(findCustomerQueue(qs, 'andi')).toBe(qs[1]);
    expect(findCustomerQueue(qs, 'bud')).toBeUndefined();
  });
});
