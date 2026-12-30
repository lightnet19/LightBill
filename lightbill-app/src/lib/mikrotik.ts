import { Router } from '@prisma/client';
import prisma from './prisma';
import { decrypt } from './crypto';
import { errorMessage } from '@/lib/errors';

/** A record from the RouterOS API: every field arrives as a string. */
type RosItem = Record<string, string>;
/** Request body sent to RouterOS / the PHP bridge. */
type RosPayload = Record<string, string | number | boolean | undefined>;

export interface IpPool {
  name: string;
  ranges: string;
  total: number;
  used: number;
  free: number;
  utilization: number;
}

export function ipToNum(ip: string): number {
  const parts = ip.trim().split('.');
  if (parts.length !== 4) return 0;
  return ((parseInt(parts[0], 10) * 16777216) +
          (parseInt(parts[1], 10) * 65536) +
          (parseInt(parts[2], 10) * 256) +
          parseInt(parts[3], 10)) >>> 0;
}

export function parseRanges(rangesStr: string): { start: number; end: number }[] {
  const segments = rangesStr.split(',');
  const ranges: { start: number; end: number }[] = [];
  for (const seg of segments) {
    const parts = seg.trim().split('-');
    if (parts.length === 2) {
      ranges.push({ start: ipToNum(parts[0]), end: ipToNum(parts[1]) });
    } else if (parts.length === 1 && parts[0]) {
      const num = ipToNum(parts[0]);
      ranges.push({ start: num, end: num });
    }
  }
  return ranges;
}

export function getPoolTotal(ranges: { start: number; end: number }[]): number {
  let total = 0;
  for (const r of ranges) {
    total += (r.end - r.start + 1);
  }
  return total;
}

export function isIpInRanges(ipNum: number, ranges: { start: number; end: number }[]): boolean {
  for (const r of ranges) {
    if (ipNum >= r.start && ipNum <= r.end) return true;
  }
  return false;
}



export interface SystemResource {
  uptime: string;
  version: string;
  'cpu-load': number;
  'free-memory': number;
  'total-memory': number;
  'free-hdd-space': number;
  'total-hdd-space': number;
}

export interface PPPoESecret {
  id: string;
  name: string;
  password?: string;
  service: string;
  profile: string;
  comment?: string;
  disabled: boolean;
  'remote-address'?: string;
}

export interface PPPoEInput {
  name: string;
  password?: string;
  service: string;
  profile: string;
  comment?: string;
  disabled: boolean;
  remoteAddress?: string;
}

export interface PPPoEActive {
  id: string;
  name: string;
  service: string;
  'caller-id'?: string;
  address: string;
  uptime: string;
  bytesIn?: bigint;
  bytesOut?: bigint;
}

export interface SyslogEntry {
  id: string;
  time: string;
  topics: string;
  message: string;
}

/**
 * Parse a data quota such as "500MB", "2GB", "1.5 GB" or "750000" (bytes)
 * into bytes (binary units, as RouterOS shows them). Empty means unlimited;
 * anything unparseable returns null so the caller can reject it.
 */
export function parseDataQuota(input: string | null | undefined): number | undefined | null {
  const v = (input ?? '').trim().toUpperCase().replace(/\s+/g, '');
  if (!v) return undefined;
  const m = v.match(/^(\d+(?:[.,]\d+)?)(B|K|KB|M|MB|G|GB|T|TB)?$/);
  if (!m) return null;
  const n = Number(m[1].replace(',', '.'));
  const unit = (m[2] || 'B')[0];
  const mult: Record<string, number> = { B: 1, K: 1024, M: 1024 ** 2, G: 1024 ** 3, T: 1024 ** 4 };
  const bytes = Math.round(n * mult[unit]);
  return bytes > 0 ? bytes : null;
}

export interface HotspotUserInput {
  name: string;
  password?: string;
  profile: string;
  comment?: string;
  limitUptime?: string;
  /** Total data quota in bytes (RouterOS limit-bytes-total). */
  limitBytesTotal?: number;
}

export interface HotspotUser {
  id: string;
  name: string;
  password?: string;
  profile: string;
  comment?: string;
  'limit-uptime'?: string;
  'limit-bytes-total'?: string;
}

export interface RouterClient {
  ping(): Promise<boolean>;
  getSystemResource(): Promise<SystemResource>;
  getPPPoESecrets(): Promise<PPPoESecret[]>;
  createPPPoESecret(secret: PPPoEInput): Promise<boolean>;
  updatePPPoESecret(name: string, fields: Partial<PPPoEInput>): Promise<boolean>;
  deletePPPoESecret(name: string): Promise<boolean>;
  getPPPoEActiveConnections(): Promise<PPPoEActive[]>;
  removePPPoEActiveConnection(name: string): Promise<boolean>;
  getInterfaceTraffic(interfaceName: string): Promise<{ rx: number; tx: number }>;
  getSyslog(limit?: number): Promise<SyslogEntry[]>;
  createHotspotUser(user: HotspotUserInput): Promise<boolean>;
  deleteHotspotUser(name: string): Promise<boolean>;
  removeHotspotActiveConnection(username: string): Promise<boolean>;
  changeSimpleQueueSpeed(username: string, rateLimit: string): Promise<boolean>;
  getIpPools(): Promise<IpPool[]>;
}


// In-Memory Storage for Simulated MikroTik Routers
interface GlobalMockStorage {
  secrets: Map<string, PPPoESecret[]>;
  active: Map<string, PPPoEActive[]>;
  hotspotUsers: Map<string, HotspotUser[]>;
  hotspotActive: Map<string, RosItem[]>;
}

// Extend globalThis safely in Next.js development environment
const globalForMock = globalThis as unknown as { mockRouterStorage: GlobalMockStorage };
if (!globalForMock.mockRouterStorage) {
  globalForMock.mockRouterStorage = {
    secrets: new Map(),
    active: new Map(),
    hotspotUsers: new Map(),
    hotspotActive: new Map(),
  };
}
const mockStorage = globalForMock.mockRouterStorage;

/** RouterOS booleans are strings in the REST API ("true"/"false"). */
function rosBool(v: boolean | undefined): string | undefined {
  return v === undefined ? undefined : v ? 'true' : 'false';
}

/**
 * Simple queue of a customer. PPPoE servers create dynamic queues named
 * "<pppoe-USERNAME>"; static queues are usually named after the username.
 * Matching on "contains" would also hit "budiman" when changing "budi".
 */
export function findCustomerQueue<T extends { name?: string }>(queues: T[], username: string): T | undefined {
  return queues.find((q) => q.name === username) ?? queues.find((q) => q.name === `<pppoe-${username}>`);
}

/** The router could not be reached on any configured channel. */
export class RouterUnavailableError extends Error {}

/** RouterOS refuses a second user of the same name: an earlier call did arrive, though its answer was lost. */
const accountExists = (answer: string) => /already have user/i.test(answer);

/**
 * RouterOS 7.18+ answers a print without results with "!empty" before "!done".
 * node-routeros does not know that word: it throws inside the socket handler
 * and the command never ends.
 */
function acceptEmptyReplies(api: object) {
  type Channel = { processPacket(packet: string[]): void };
  const lib = api as { openChannel(): Channel };
  const open = lib.openChannel.bind(lib);
  lib.openChannel = () => {
    const channel = open();
    const process = channel.processPacket.bind(channel);
    channel.processPacket = (packet) => { if (packet[0] !== '!empty') process(packet); };
    return channel;
  };
}

// Resilient fetch helper with timeout support
async function fetchWithTimeout(url: string, options: RequestInit, timeoutMs = 10000) {
  const controller = new AbortController();
  const id = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetch(url, {
      ...options,
      signal: controller.signal,
    });
    clearTimeout(id);
    return response;
  } catch (err) {
    clearTimeout(id);
    throw err;
  }
}

export type RouterWithConnectionOptions = Router & {
  connectionMode?: 'auto' | 'local' | 'public' | 'vpn' | 'tunnel' | 'simulation' | string | null;
  publicHost?: string | null;
  publicPort?: number | null;
  vpnHost?: string | null;
  vpnPort?: number | null;
  tunnelUrl?: string | null;
};

// ==========================================
// 1. CLIENT ROUTEROS V7 (REST API)
// ==========================================
export class RouterOSv7Client implements RouterClient {
  private baseUrl: string;
  private authHeader: string;

  constructor(router: Router & RouterWithConnectionOptions, overrideUrl?: string) {
    if (overrideUrl) {
      this.baseUrl = `${overrideUrl}/rest`;
    } else {
      const protocol = router.port === 443 ? 'https' : 'http';
      this.baseUrl = `${protocol}://${router.host}:${router.port}/rest`;
    }
    const credentials = Buffer.from(`${router.username}:${router.password}`).toString('base64');
    this.authHeader = `Basic ${credentials}`;
  }

  private getHeaders(): HeadersInit {
    return {
      'Authorization': this.authHeader,
      'Content-Type': 'application/json',
    };
  }

  async ping(): Promise<boolean> {
    try {
      const res = await fetchWithTimeout(`${this.baseUrl}/system/resource`, {
        method: 'GET',
        headers: this.getHeaders(),
      }, 5000);
      return res.status === 200;
    } catch {
      return false;
    }
  }

  async getSystemResource(): Promise<SystemResource> {
    const res = await fetchWithTimeout(`${this.baseUrl}/system/resource`, {
      method: 'GET',
      headers: this.getHeaders(),
    });
    if (!res.ok) throw new Error(`HTTP Error ${res.status}: Gagal mengambil data resource MikroTik`);
    const data = await res.json();
    const item = Array.isArray(data) ? data[0] : data;
    return {
      uptime: item.uptime || 'unknown',
      version: item.version || 'unknown',
      'cpu-load': parseInt(item['cpu-load']) || 0,
      'free-memory': parseInt(item['free-memory']) || 0,
      'total-memory': parseInt(item['total-memory']) || 0,
      'free-hdd-space': parseInt(item['free-hdd-space']) || 0,
      'total-hdd-space': parseInt(item['total-hdd-space']) || 0,
    };
  }

  async getPPPoESecrets(): Promise<PPPoESecret[]> {
    const res = await fetchWithTimeout(`${this.baseUrl}/ppp/secret`, {
      method: 'GET',
      headers: this.getHeaders(),
    });
    if (!res.ok) throw new Error(`HTTP Error ${res.status}: Gagal mengambil PPPoE Secrets dari MikroTik`);
    const data = await res.json();
    return (data || []).map((item: RosItem) => ({
      id: item['.id'] || item.id,
      name: item.name,
      password: item.password,
      service: item.service || 'any',
      profile: item.profile,
      comment: item.comment,
      disabled: String(item.disabled) === 'true', // string from REST, boolean from some bridges
      'remote-address': item['remote-address'],
    }));
  }

  private async findSecretIdByName(name: string): Promise<string | null> {
    try {
      const res = await fetchWithTimeout(
        `${this.baseUrl}/ppp/secret?name=${encodeURIComponent(name)}`,
        {
          method: 'GET',
          headers: this.getHeaders(),
        }
      );
      if (res.ok) {
        const data = await res.json();
        const found = Array.isArray(data) ? data[0] : data;
        if (found && (found['.id'] || found.id)) {
          return found['.id'] || found.id;
        }
      }
    } catch {
      // Fallback to fetch all and search
    }

    const all = await this.getPPPoESecrets();
    const found = all.find(s => s.name === name);
    return found ? found.id : null;
  }

  async createPPPoESecret(secret: PPPoEInput): Promise<boolean> {
    const payload: RosPayload = {
      name: secret.name,
      password: secret.password,
      service: secret.service,
      profile: secret.profile,
      comment: secret.comment,
      disabled: rosBool(secret.disabled),
    };
    if (secret.remoteAddress) {
      payload['remote-address'] = secret.remoteAddress;
    }

    // RouterOS REST: PUT on a menu adds a record; POST is for commands.
    const res = await fetchWithTimeout(`${this.baseUrl}/ppp/secret`, {
      method: 'PUT',
      headers: this.getHeaders(),
      body: JSON.stringify(payload),
    });
    return res.ok || res.status === 201;
  }

  async updatePPPoESecret(name: string, fields: Partial<PPPoEInput>): Promise<boolean> {
    const id = await this.findSecretIdByName(name);
    if (!id) throw new Error(`Secret "${name}" tidak ditemukan di MikroTik`);

    const payload: RosPayload = {};
    if (fields.password !== undefined) payload.password = fields.password;
    if (fields.service !== undefined) payload.service = fields.service;
    if (fields.profile !== undefined) payload.profile = fields.profile;
    if (fields.comment !== undefined) payload.comment = fields.comment;
    if (fields.disabled !== undefined) payload.disabled = rosBool(fields.disabled);
    if (fields.remoteAddress !== undefined) payload['remote-address'] = fields.remoteAddress;

    const res = await fetchWithTimeout(`${this.baseUrl}/ppp/secret/${id}`, {
      method: 'PATCH',
      headers: this.getHeaders(),
      body: JSON.stringify(payload),
    });
    return res.ok;
  }

  async deletePPPoESecret(name: string): Promise<boolean> {
    const id = await this.findSecretIdByName(name);
    if (!id) return true; // Already deleted or not found

    const res = await fetchWithTimeout(`${this.baseUrl}/ppp/secret/${id}`, {
      method: 'DELETE',
      headers: this.getHeaders(),
    });
    return res.ok;
  }

  async getPPPoEActiveConnections(): Promise<PPPoEActive[]> {
    const res = await fetchWithTimeout(`${this.baseUrl}/ppp/active`, {
      method: 'GET',
      headers: this.getHeaders(),
    });
    if (!res.ok) throw new Error(`HTTP Error ${res.status}: Gagal mengambil PPPoE Active Connections dari MikroTik`);
    const data = await res.json();
    return (data || []).map((item: RosItem) => ({
      id: item['.id'] || item.id,
      name: item.name,
      service: item.service,
      'caller-id': item['caller-id'],
      address: item.address,
      uptime: item.uptime,
      bytesIn: item['bytes-in'] ? BigInt(item['bytes-in']) : BigInt(0),
      bytesOut: item['bytes-out'] ? BigInt(item['bytes-out']) : BigInt(0),
    }));
  }

  async removePPPoEActiveConnection(name: string): Promise<boolean> {
    try {
      const res = await fetchWithTimeout(`${this.baseUrl}/ppp/active`, {
        method: 'GET',
        headers: this.getHeaders(),
      });
      if (!res.ok) return false;
      const data = await res.json();
      // One account may be connected on several devices: end every session.
      let ok = true;
      for (const active of (data || []).filter((item: RosItem) => item.name === name)) {
        const delRes = await fetchWithTimeout(`${this.baseUrl}/ppp/active/${active['.id'] || active.id}`, {
          method: 'DELETE',
          headers: this.getHeaders(),
        });
        // 404: it ended by itself in the meantime.
        if (!delRes.ok && delRes.status !== 404) ok = false;
      }
      return ok;
    } catch {
      return false;
    }
  }

  async getInterfaceTraffic(interfaceName: string): Promise<{ rx: number; tx: number }> {
    try {
      const res = await fetchWithTimeout(`${this.baseUrl}/interface/monitor-traffic`, {
        method: 'POST',
        headers: this.getHeaders(),
        body: JSON.stringify({
          interface: interfaceName,
          once: '', // a flag: present with an empty value
        })
      }, 5000);
      if (!res.ok) {
        return this.getInterfaceBytesFallback(interfaceName);
      }
      const data = await res.json();
      const stats = Array.isArray(data) ? data[0] : data;
      if (stats) {
        return {
          rx: parseInt(stats['rx-bits-per-second']) || 0,
          tx: parseInt(stats['tx-bits-per-second']) || 0
        };
      }
      return { rx: 0, tx: 0 };
    } catch (err) {
      console.error("v7 traffic monitor error, falling back to bytes:", err);
      return this.getInterfaceBytesFallback(interfaceName);
    }
  }

  /**
   * When monitor-traffic is unavailable no rate can be derived from a single
   * request (rx-byte/tx-byte are totals since boot), so report zero instead
   * of totals that would show as an impossible bit rate.
   */
  private async getInterfaceBytesFallback(_interfaceName: string): Promise<{ rx: number; tx: number }> {
    return { rx: 0, tx: 0 };
  }

  async getSyslog(limit: number = 100): Promise<SyslogEntry[]> {
    try {
      const res = await fetchWithTimeout(`${this.baseUrl}/log?detail`, {
        method: 'GET',
        headers: this.getHeaders(),
      }, 5000);
      if (!res.ok) return [];
      const data = await res.json();
      const logs = Array.isArray(data) ? data : [];
      return logs.slice(-limit).map((item: RosItem) => ({
        id: item['.id'] || item.id || Math.random().toString(),
        time: item.time || '',
        topics: item.topics || '',
        message: item.message || '',
      }));
    } catch {
      return [];
    }
  }

  private async findHotspotUserIdByName(name: string): Promise<string | null> {
    try {
      const res = await fetchWithTimeout(
        `${this.baseUrl}/ip/hotspot/user?name=${encodeURIComponent(name)}`,
        {
          method: 'GET',
          headers: this.getHeaders(),
        },
        5000
      );
      if (!res.ok) return null;
      const data = await res.json();
      if (Array.isArray(data) && data.length > 0) {
        return data[0]['.id'] || data[0].id || null;
      }
      return null;
    } catch {
      return null;
    }
  }

  async createHotspotUser(user: HotspotUserInput): Promise<boolean> {
    try {
      const payload: RosPayload = {
        name: user.name,
        password: user.password || '',
        profile: user.profile,
        comment: user.comment,
      };
      if (user.limitUptime) {
        payload['limit-uptime'] = user.limitUptime;
      }
      if (user.limitBytesTotal) {
        payload['limit-bytes-total'] = String(user.limitBytesTotal);
      }
      const res = await fetchWithTimeout(`${this.baseUrl}/ip/hotspot/user`, {
        method: 'PUT',
        headers: this.getHeaders(),
        body: JSON.stringify(payload),
      }, 5000);
      return res.ok || accountExists(await res.text());
    } catch {
      return false;
    }
  }

  async deleteHotspotUser(name: string): Promise<boolean> {
    try {
      const id = await this.findHotspotUserIdByName(name);
      if (!id) return true; // already deleted or not found
      const res = await fetchWithTimeout(`${this.baseUrl}/ip/hotspot/user/${id}`, {
        method: 'DELETE',
        headers: this.getHeaders(),
      }, 5000);
      return res.ok;
    } catch {
      return false;
    }
  }

  async removeHotspotActiveConnection(username: string): Promise<boolean> {
    try {
      const res = await fetchWithTimeout(`${this.baseUrl}/ip/hotspot/active`, {
        method: 'GET',
        headers: this.getHeaders(),
      });
      if (!res.ok) return false;
      const data = await res.json();
      // One account may be connected on several devices: end every session.
      let ok = true;
      for (const active of (data || []).filter((item: RosItem) => item.user === username)) {
        const delRes = await fetchWithTimeout(`${this.baseUrl}/ip/hotspot/active/${active['.id'] || active.id}`, {
          method: 'DELETE',
          headers: this.getHeaders(),
        });
        // 404: it ended by itself in the meantime.
        if (!delRes.ok && delRes.status !== 404) ok = false;
      }
      return ok;
    } catch {
      return false;
    }
  }

  async changeSimpleQueueSpeed(username: string, rateLimit: string): Promise<boolean> {
    try {
      const res = await fetchWithTimeout(`${this.baseUrl}/queue/simple`, {
        method: 'GET',
        headers: this.getHeaders(),
      });
      if (!res.ok) return false;
      const data = await res.json();
      const queue = findCustomerQueue<RosItem>(data || [], username);
      if (!queue) return false;

      const id = queue['.id'] || queue.id;
      const patchRes = await fetchWithTimeout(`${this.baseUrl}/queue/simple/${id}`, {
        method: 'PATCH',
        headers: this.getHeaders(),
        body: JSON.stringify({
          'max-limit': rateLimit,
        }),
      });
      return patchRes.ok;
    } catch {
      return false;
    }
  }

  async getIpPools(): Promise<IpPool[]> {
    try {
      const [poolRes, leaseRes, activeRes] = await Promise.all([
        fetchWithTimeout(`${this.baseUrl}/ip/pool`, { method: 'GET', headers: this.getHeaders() }, 5000),
        fetchWithTimeout(`${this.baseUrl}/ip/dhcp-server/lease`, { method: 'GET', headers: this.getHeaders() }, 5000),
        fetchWithTimeout(`${this.baseUrl}/ppp/active`, { method: 'GET', headers: this.getHeaders() }, 5000)
      ]);

      const pools = poolRes.ok ? await poolRes.json() : [];
      const leases = leaseRes.ok ? await leaseRes.json() : [];
      const actives = activeRes.ok ? await activeRes.json() : [];

      const usedIps = new Set<string>();
      for (const lease of leases) {
        if (lease.address) usedIps.add(lease.address);
      }
      for (const active of actives) {
        if (active.address) usedIps.add(active.address);
      }

      const usedIpNums = Array.from(usedIps).map(ip => ipToNum(ip));

      return (pools || []).map((p: RosItem) => {
        const name = p.name || 'unknown';
        const rangesStr = p.ranges || '';
        const ranges = parseRanges(rangesStr);
        const total = getPoolTotal(ranges);

        let used = 0;
        if (total > 0) {
          for (const ipNum of usedIpNums) {
            if (isIpInRanges(ipNum, ranges)) {
              used++;
            }
          }
        }

        const free = Math.max(0, total - used);
        const utilization = total > 0 ? parseFloat(((used / total) * 100).toFixed(1)) : 0;

        return { name, ranges: rangesStr, total, used, free, utilization };
      });
    } catch (err) {
      console.error('Error fetching IP pools in RouterOSv7Client:', err);
      return [];
    }
  }
}


// ==========================================
// 2. CLIENT ROUTEROS V6 (PHP BRIDGE)
// ==========================================
export class RouterOSv6BridgeClient implements RouterClient {
  private bridgeUrl: string;
  private routerConfig: { host: string; port: number; username: string; password: string };

  constructor(router: Router) {
    if (!router.bridgeUrl) throw new Error('Bridge URL harus diisi untuk RouterOS v6');
    this.bridgeUrl = router.bridgeUrl;
    this.routerConfig = {
      host: router.host,
      // RouterOS API port of the router (8728 unless the ISP changed it).
      port: router.port || 8728,
      username: router.username,
      password: router.password,
    };
  }

  // eslint-disable-next-line @typescript-eslint/no-explicit-any -- bridge replies vary per action; callers map the fields they use
  private async postBridge(action: string, params: RosPayload = {}): Promise<any> {
    const res = await fetchWithTimeout(this.bridgeUrl, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        router: this.routerConfig,
        action,
        params,
      }),
    });

    if (!res.ok) {
      throw new Error(`PHP Bridge Error HTTP ${res.status}`);
    }

    const data = await res.json();
    if (data.status === 'error') {
      throw new Error(data.message || 'Error tidak diketahui dari PHP Bridge');
    }
    return data.result;
  }

  async ping(): Promise<boolean> {
    try {
      const res = await this.postBridge('ping');
      return res === true;
    } catch {
      return false;
    }
  }

  async getSystemResource(): Promise<SystemResource> {
    const data = await this.postBridge('system_resource');
    return {
      uptime: data.uptime || 'unknown',
      version: data.version || 'unknown',
      'cpu-load': parseInt(data['cpu-load']) || 0,
      'free-memory': parseInt(data['free-memory']) || 0,
      'total-memory': parseInt(data['total-memory']) || 0,
      'free-hdd-space': parseInt(data['free-hdd-space']) || 0,
      'total-hdd-space': parseInt(data['total-hdd-space']) || 0,
    };
  }

  async getPPPoESecrets(): Promise<PPPoESecret[]> {
    const data = await this.postBridge('ppp_secret_get');
    return (data || []).map((item: RosItem) => ({
      id: item['.id'] || item.id,
      name: item.name,
      password: item.password,
      service: item.service || 'any',
      profile: item.profile,
      comment: item.comment,
      disabled: String(item.disabled) === 'true', // string from REST, boolean from some bridges
      'remote-address': item['remote-address'],
    }));
  }

  async createPPPoESecret(secret: PPPoEInput): Promise<boolean> {
    await this.postBridge('ppp_secret_add', {
      name: secret.name,
      password: secret.password,
      service: secret.service,
      profile: secret.profile,
      comment: secret.comment,
      disabled: secret.disabled ? 'true' : 'false',
      'remote-address': secret.remoteAddress,
    });
    return true;
  }

  async updatePPPoESecret(name: string, fields: Partial<PPPoEInput>): Promise<boolean> {
    const payload: RosPayload = { name };
    if (fields.password !== undefined) payload.password = fields.password;
    if (fields.service !== undefined) payload.service = fields.service;
    if (fields.profile !== undefined) payload.profile = fields.profile;
    if (fields.comment !== undefined) payload.comment = fields.comment;
    if (fields.disabled !== undefined) payload.disabled = fields.disabled ? 'true' : 'false';
    if (fields.remoteAddress !== undefined) payload['remote-address'] = fields.remoteAddress;

    await this.postBridge('ppp_secret_set', payload);
    return true;
  }

  async deletePPPoESecret(name: string): Promise<boolean> {
    await this.postBridge('ppp_secret_remove', { name });
    return true;
  }

  async getPPPoEActiveConnections(): Promise<PPPoEActive[]> {
    const data = await this.postBridge('ppp_active_get');
    return (data || []).map((item: RosItem) => ({
      id: item['.id'] || item.id,
      name: item.name,
      service: item.service,
      'caller-id': item['caller-id'],
      address: item.address,
      uptime: item.uptime,
      bytesIn: item['bytes-in'] ? BigInt(item['bytes-in']) : BigInt(0),
      bytesOut: item['bytes-out'] ? BigInt(item['bytes-out']) : BigInt(0),
    }));
  }

  async removePPPoEActiveConnection(name: string): Promise<boolean> {
    await this.postBridge('ppp_active_remove', { name });
    return true;
  }

  async getInterfaceTraffic(interfaceName: string): Promise<{ rx: number; tx: number }> {
    try {
      const data = await this.postBridge('interface_monitor_traffic', { interface: interfaceName });
      if (data) {
        return {
          rx: parseInt(data['rx-bits-per-second']) || 0,
          tx: parseInt(data['tx-bits-per-second']) || 0
        };
      }
      return { rx: 0, tx: 0 };
    } catch {
      return { rx: 0, tx: 0 };
    }
  }

  async getSyslog(limit: number = 100): Promise<SyslogEntry[]> {
    try {
      const data = await this.postBridge('log_get');
      const logs = Array.isArray(data) ? data : [];
      return logs.slice(-limit).map((item: RosItem) => ({
        id: item['.id'] || item.id || Math.random().toString(),
        time: item.time || '',
        topics: item.topics || '',
        message: item.message || '',
      }));
    } catch {
      return [];
    }
  }

  async createHotspotUser(user: HotspotUserInput): Promise<boolean> {
    try {
      await this.postBridge('hotspot_user_add', {
        name: user.name,
        password: user.password,
        profile: user.profile,
        comment: user.comment,
        'limit-uptime': user.limitUptime,
        ...(user.limitBytesTotal ? { 'limit-bytes-total': String(user.limitBytesTotal) } : {}),
      });
      return true;
    } catch (err) {
      return accountExists(errorMessage(err));
    }
  }

  async deleteHotspotUser(name: string): Promise<boolean> {
    try {
      await this.postBridge('hotspot_user_remove', { name });
      return true;
    } catch {
      return false;
    }
  }

  async removeHotspotActiveConnection(username: string): Promise<boolean> {
    try {
      await this.postBridge('hotspot_active_remove', { name: username, user: username });
      return true;
    } catch {
      return false;
    }
  }

  async changeSimpleQueueSpeed(username: string, rateLimit: string): Promise<boolean> {
    try {
      return (await this.postBridge('queue_simple_set', { name: username, 'max-limit': rateLimit })) === true;
    } catch {
      return false;
    }
  }

  async getIpPools(): Promise<IpPool[]> {
    try {
      const pools = await this.postBridge('ip_pool_get').catch(() => []);
      const leases = await this.postBridge('dhcp_lease_get').catch(() => []);
      const actives = await this.postBridge('ppp_active_get').catch(() => []);

      const usedIps = new Set<string>();
      for (const lease of (leases || [])) {
        if (lease.address) usedIps.add(lease.address);
      }
      for (const active of (actives || [])) {
        if (active.address) usedIps.add(active.address);
      }

      const usedIpNums = Array.from(usedIps).map(ip => ipToNum(ip));

      return (pools || []).map((p: RosItem) => {
        const name = p.name || 'unknown';
        const rangesStr = p.ranges || '';
        const ranges = parseRanges(rangesStr);
        const total = getPoolTotal(ranges);

        let used = 0;
        if (total > 0) {
          for (const ipNum of usedIpNums) {
            if (isIpInRanges(ipNum, ranges)) {
              used++;
            }
          }
        }

        const free = Math.max(0, total - used);
        const utilization = total > 0 ? parseFloat(((used / total) * 100).toFixed(1)) : 0;

        return { name, ranges: rangesStr, total, used, free, utilization };
      });
    } catch (err) {
      console.error('Error fetching IP pools in RouterOSv6BridgeClient:', err);
      return [];
    }
  }
}


// ==========================================
// 3. CLIENT MIKROTIK API NATIVE (port 8728)
//    Mendukung RouterOS v6 & v7
// ==========================================
export class RouterOSApiNativeClient implements RouterClient {
  private host: string;
  private port: number;
  private username: string;
  private password: string;
  private timeout: number;

  constructor(cfg: { host: string; port: number; username: string; password: string; timeout?: number }) {
    this.host     = cfg.host;
    this.port     = cfg.port;
    this.username = cfg.username;
    this.password = cfg.password;
    this.timeout  = cfg.timeout ?? 10;
  }

  // Buka koneksi, jalankan fn, tutup koneksi — selalu bersih
  private async withConnection<T>(fn: (api: import('node-routeros').RouterOSAPI) => Promise<T>): Promise<T> {
    const { RouterOSAPI } = await import('node-routeros');
    const api = new RouterOSAPI({
      host:     this.host,
      port:     this.port,
      user:     this.username,
      password: this.password,
      timeout:  this.timeout,
    });
    acceptEmptyReplies(api);
    // After login the library reports a lost connection only as an event, and
    // leaves the running command unanswered for ever.
    const lost = new Promise<never>((_, reject) => {
      api.on('error', reject);
      api.on('close', () => reject(new Error('Koneksi ke router terputus.')));
    });
    lost.catch(() => {});
    await api.connect();
    try {
      return await Promise.race([fn(api), lost]);
    } finally {
      try { api.close(); } catch {}
    }
  }

  async ping(): Promise<boolean> {
    try {
      await this.withConnection(async (api) => {
        await api.write('/system/resource/print');
      });
      return true;
    } catch {
      return false;
    }
  }

  async getSystemResource(): Promise<SystemResource> {
    return this.withConnection(async (api) => {
      const [item] = await api.write('/system/resource/print');
      return {
        uptime:           item.uptime   || 'unknown',
        version:          item.version  || 'unknown',
        'cpu-load':       parseInt(item['cpu-load'])       || 0,
        'free-memory':    parseInt(item['free-memory'])    || 0,
        'total-memory':   parseInt(item['total-memory'])   || 0,
        'free-hdd-space': parseInt(item['free-hdd-space']) || 0,
        'total-hdd-space':parseInt(item['total-hdd-space'])|| 0,
      };
    });
  }

  async getPPPoESecrets(): Promise<PPPoESecret[]> {
    return this.withConnection(async (api) => {
      const data = await api.write('/ppp/secret/print');
      return (data || []).map((item: RosItem) => ({
        id:               item['.id'] || item.id,
        name:             item.name,
        password:         item.password,
        service:          item.service || 'any',
        profile:          item.profile,
        comment:          item.comment,
        disabled:         String(item.disabled) === 'true',
        'remote-address': item['remote-address'],
      }));
    });
  }

  async createPPPoESecret(secret: PPPoEInput): Promise<boolean> {
    await this.withConnection(async (api) => {
      const params = [
        `=name=${secret.name}`,
        `=password=${secret.password || ''}`,
        `=service=${secret.service}`,
        `=profile=${secret.profile}`,
        `=disabled=${secret.disabled ? 'yes' : 'no'}`,
      ];
      if (secret.comment)       params.push(`=comment=${secret.comment}`);
      if (secret.remoteAddress) params.push(`=remote-address=${secret.remoteAddress}`);
      await api.write('/ppp/secret/add', params);
    });
    return true;
  }

  async updatePPPoESecret(name: string, fields: Partial<PPPoEInput>): Promise<boolean> {
    await this.withConnection(async (api) => {
      const found = await api.write('/ppp/secret/print', [`?name=${name}`]);
      if (!found?.length) throw new Error(`Secret "${name}" tidak ditemukan di MikroTik`);
      const id = found[0]['.id'];
      const params = [`=.id=${id}`];
      if (fields.password      !== undefined) params.push(`=password=${fields.password}`);
      if (fields.service       !== undefined) params.push(`=service=${fields.service}`);
      if (fields.profile       !== undefined) params.push(`=profile=${fields.profile}`);
      if (fields.disabled      !== undefined) params.push(`=disabled=${fields.disabled ? 'yes' : 'no'}`);
      if (fields.comment       !== undefined) params.push(`=comment=${fields.comment}`);
      if (fields.remoteAddress !== undefined) params.push(`=remote-address=${fields.remoteAddress}`);
      await api.write('/ppp/secret/set', params);
    });
    return true;
  }

  async deletePPPoESecret(name: string): Promise<boolean> {
    await this.withConnection(async (api) => {
      const found = await api.write('/ppp/secret/print', [`?name=${name}`]);
      if (!found?.length) return; // sudah tidak ada
      await api.write('/ppp/secret/remove', [`=.id=${found[0]['.id']}`]);
    });
    return true;
  }

  async getPPPoEActiveConnections(): Promise<PPPoEActive[]> {
    return this.withConnection(async (api) => {
      const data = await api.write('/ppp/active/print');
      return (data || []).map((item: RosItem) => ({
        id:          item['.id'] || item.id,
        name:        item.name,
        service:     item.service,
        'caller-id': item['caller-id'],
        address:     item.address,
        uptime:      item.uptime,
        bytesIn:     item['bytes-in']  ? BigInt(item['bytes-in'])  : BigInt(0),
        bytesOut:    item['bytes-out'] ? BigInt(item['bytes-out']) : BigInt(0),
      }));
    });
  }

  async removePPPoEActiveConnection(name: string): Promise<boolean> {
    await this.withConnection(async (api) => {
      const found = await api.write('/ppp/active/print', [`?name=${name}`]);
      for (const session of found ?? []) await api.write('/ppp/active/remove', [`=.id=${session['.id']}`]);
    });
    return true;
  }

  async getInterfaceTraffic(interfaceName: string): Promise<{ rx: number; tx: number }> {
    try {
      return await this.withConnection(async (api) => {
        const data = await api.write('/interface/monitor-traffic', [
          `=interface=${interfaceName}`,
          '=once=',
        ]);
        const stats = Array.isArray(data) ? data[0] : data;
        return {
          rx: parseInt(stats?.['rx-bits-per-second']) || 0,
          tx: parseInt(stats?.['tx-bits-per-second']) || 0,
        };
      });
    } catch {
      return { rx: 0, tx: 0 };
    }
  }

  async getSyslog(limit: number = 100): Promise<SyslogEntry[]> {
    try {
      return await this.withConnection(async (api) => {
        const data = await api.write('/log/print');
        const logs = Array.isArray(data) ? data : [];
        return logs.slice(-limit).map((item: RosItem) => ({
          id: item['.id'] || item.id || Math.random().toString(),
          time: item.time || '',
          topics: item.topics || '',
          message: item.message || '',
        }));
      });
    } catch {
      return [];
    }
  }

  async createHotspotUser(user: HotspotUserInput): Promise<boolean> {
    try {
      await this.withConnection(async (api) => {
        const params = [
          `=name=${user.name}`,
          `=password=${user.password || ''}`,
          `=profile=${user.profile}`,
        ];
        if (user.comment) params.push(`=comment=${user.comment}`);
        if (user.limitUptime) params.push(`=limit-uptime=${user.limitUptime}`);
        if (user.limitBytesTotal) params.push(`=limit-bytes-total=${user.limitBytesTotal}`);
        await api.write('/ip/hotspot/user/add', params);
      });
      return true;
    } catch (err) {
      return accountExists(errorMessage(err));
    }
  }

  async deleteHotspotUser(name: string): Promise<boolean> {
    try {
      await this.withConnection(async (api) => {
        const found = await api.write('/ip/hotspot/user/print', [`?name=${name}`]);
        if (!found?.length) return;
        await api.write('/ip/hotspot/user/remove', [`=.id=${found[0]['.id']}`]);
      });
      return true;
    } catch {
      return false;
    }
  }

  async removeHotspotActiveConnection(username: string): Promise<boolean> {
    try {
      await this.withConnection(async (api) => {
        const found = await api.write('/ip/hotspot/active/print', [`?user=${username}`]);
        for (const session of found ?? []) await api.write('/ip/hotspot/active/remove', [`=.id=${session['.id']}`]);
      });
      return true;
    } catch {
      return false;
    }
  }

  async changeSimpleQueueSpeed(username: string, rateLimit: string): Promise<boolean> {
    try {
      return await this.withConnection(async (api) => {
        const queue = findCustomerQueue<RosItem>(await api.write('/queue/simple/print'), username);
        if (!queue) return false;
        await api.write('/queue/simple/set', [`=.id=${queue['.id']}`, `=max-limit=${rateLimit}`]);
        return true;
      });
    } catch {
      return false;
    }
  }

  async getIpPools(): Promise<IpPool[]> {
    try {
      return await this.withConnection(async (api) => {
        const pools = await api.write('/ip/pool/print').catch(() => []);
        const leases = await api.write('/ip/dhcp-server/lease/print').catch(() => []);
        const actives = await api.write('/ppp/active/print').catch(() => []);

        const usedIps = new Set<string>();
        for (const lease of (leases || [])) {
          if (lease.address) usedIps.add(lease.address);
        }
        for (const active of (actives || [])) {
          if (active.address) usedIps.add(active.address);
        }

        const usedIpNums = Array.from(usedIps).map(ip => ipToNum(ip));

        return (pools || []).map((p: RosItem) => {
          const name = p.name || 'unknown';
          const rangesStr = p.ranges || '';
          const ranges = parseRanges(rangesStr);
          const total = getPoolTotal(ranges);

          let used = 0;
          if (total > 0) {
            for (const ipNum of usedIpNums) {
              if (isIpInRanges(ipNum, ranges)) {
                used++;
              }
            }
          }

          const free = Math.max(0, total - used);
          const utilization = total > 0 ? parseFloat(((used / total) * 100).toFixed(1)) : 0;

          return { name, ranges: rangesStr, total, used, free, utilization };
        });
      });
    } catch (err) {
      console.error('Error fetching IP pools in RouterOSApiNativeClient:', err);
      return [];
    }
  }
}


// ==========================================
// 4. SMART SIMULATION MIKROTIK CLIENT
// ==========================================
export class RouterSimulationClient implements RouterClient {
  private routerId: string;
  private routerName: string;
  private routerVersion: string;

  constructor(router: Router) {
    this.routerId = router.id;
    this.routerName = router.name;
    this.routerVersion = router.version || 'v7';
  }

  private async ensureInitialized() {
    if (!mockStorage.secrets.has(this.routerId)) {
      try {
        // Fetch actual customers mapped to this router in local DB to keep database & simulation 100% in sync
        const customers = await prisma.customer.findMany({
          where: { routerId: this.routerId },
          include: { package: true },
        });

        const secrets: PPPoESecret[] = customers
          .filter((c) => !!c.pppoeUser)
          .map((c, index: number) => ({
            id: `secret-${c.id}`,
            name: c.pppoeUser!,
            password: c.pppoePass || '12345',
            service: 'pppoe',
            profile: c.package?.profileName || 'default',
            comment: `LNB-${c.name}`,
            disabled: c.status !== 'active',
            'remote-address': c.ipAddress || `10.10.10.${10 + index}`,
          }));

        // Generate active connections for 80% of enabled PPPoE secrets
        const active: PPPoEActive[] = secrets
          .filter((s) => !s.disabled)
          .slice(0, Math.ceil(secrets.length * 0.8))
          .map((s, index: number) => ({
            id: `sim-sess-${s.id.slice(-12)}`,
            name: s.name,
            service: 'pppoe',
            'caller-id': `00:11:22:33:44:${50 + index}`,
            address: s['remote-address'] || `10.10.10.${10 + index}`,
            uptime: `${Math.floor(Math.random() * 4) + 1}d ${Math.floor(Math.random() * 24)}h ${Math.floor(Math.random() * 60)}m`,
            bytesIn: BigInt(Math.floor(Math.random() * 1000000000) + 50000000),
            bytesOut: BigInt(Math.floor(Math.random() * 200000000) + 10000000),
          }));

        mockStorage.secrets.set(this.routerId, secrets);
        mockStorage.active.set(this.routerId, active);
        mockStorage.hotspotUsers.set(this.routerId, []);
        mockStorage.hotspotActive.set(this.routerId, []);
      } catch {
        // Static fallback if DB is not reachable/ready
        mockStorage.secrets.set(this.routerId, []);
        mockStorage.active.set(this.routerId, []);
        mockStorage.hotspotUsers.set(this.routerId, []);
        mockStorage.hotspotActive.set(this.routerId, []);
      }
    }
  }

  async ping(): Promise<boolean> {
    return true;
  }

  async getSystemResource(): Promise<SystemResource> {
    // Dynamic HSL-tailored CPU Load simulation (values change gently to look fully active/alive)
    const seed = Date.now();
    const cpuBase = this.routerName.includes('CCR') ? 5 : 12; // CCR1036 has more cores -> lower base load
    const cpuLoad = Math.floor(cpuBase + Math.sin(seed / 15000) * 4 + Math.random() * 2);

    return {
      uptime: '18w5d04h12m32s',
      version: this.routerVersion === 'v6' ? '6.49.10' : '7.12.1',
      'cpu-load': Math.max(1, cpuLoad),
      'free-memory': 1424000000 + Math.floor(Math.sin(seed / 8000) * 12000000), // ~1.4GB free memory
      'total-memory': 2147483648, // 2GB total memory
      'free-hdd-space': 3950000000,
      'total-hdd-space': 8589934592, // 8GB SSD
    };
  }

  async getPPPoESecrets(): Promise<PPPoESecret[]> {
    await this.ensureInitialized();
    return mockStorage.secrets.get(this.routerId) || [];
  }

  async createPPPoESecret(secret: PPPoEInput): Promise<boolean> {
    await this.ensureInitialized();
    const secrets = mockStorage.secrets.get(this.routerId) || [];

    // Avoid duplicate usernames
    if (secrets.some(s => s.name.toLowerCase() === secret.name.toLowerCase())) {
      return false;
    }

    const newSecret: PPPoESecret = {
      id: `secret-${Date.now()}`,
      name: secret.name,
      password: secret.password,
      service: secret.service,
      profile: secret.profile,
      comment: secret.comment,
      disabled: secret.disabled,
      'remote-address': secret.remoteAddress,
    };

    secrets.push(newSecret);
    mockStorage.secrets.set(this.routerId, secrets);
    return true;
  }

  /**
   * The simulated router loads its secrets from the database once per process.
   * A customer added to this router afterwards by another path (another
   * process, a direct import) is picked up here, like a real router that
   * already has the account, instead of the update failing as "rejected".
   */
  private async adoptFromDatabase(name: string): Promise<boolean> {
    try {
      const customer = await prisma.customer.findFirst({
        where: { routerId: this.routerId, pppoeUser: name },
        include: { package: true },
      });
      if (!customer?.pppoeUser) return false;
      const secrets = mockStorage.secrets.get(this.routerId) || [];
      secrets.push({
        id: `secret-${customer.id}`,
        name: customer.pppoeUser,
        password: customer.pppoePass || '',
        service: 'pppoe',
        profile: customer.package?.profileName || 'default',
        comment: `LNB-${customer.name}`,
        disabled: customer.status !== 'active',
        'remote-address': customer.ipAddress || undefined,
      });
      mockStorage.secrets.set(this.routerId, secrets);
      return true;
    } catch {
      return false;
    }
  }

  async updatePPPoESecret(name: string, fields: Partial<PPPoEInput>): Promise<boolean> {
    await this.ensureInitialized();
    const findIndex = () => (mockStorage.secrets.get(this.routerId) || []).findIndex(s => s.name.toLowerCase() === name.toLowerCase());
    let index = findIndex();
    if (index === -1 && (await this.adoptFromDatabase(name))) index = findIndex();
    if (index === -1) return false;
    const secrets = mockStorage.secrets.get(this.routerId) || [];

    secrets[index] = {
      ...secrets[index],
      password: fields.password !== undefined ? fields.password : secrets[index].password,
      service: fields.service !== undefined ? fields.service : secrets[index].service,
      profile: fields.profile !== undefined ? fields.profile : secrets[index].profile,
      comment: fields.comment !== undefined ? fields.comment : secrets[index].comment,
      disabled: fields.disabled !== undefined ? fields.disabled : secrets[index].disabled,
      'remote-address': fields.remoteAddress !== undefined ? fields.remoteAddress : secrets[index]['remote-address'],
    };

    mockStorage.secrets.set(this.routerId, secrets);

    // If a secret is disabled or updated to disabled, remove it from active connection simulation
    if (fields.disabled === true) {
      const active = mockStorage.active.get(this.routerId) || [];
      const filtered = active.filter(a => a.name.toLowerCase() !== name.toLowerCase());
      mockStorage.active.set(this.routerId, filtered);
    }

    return true;
  }

  async deletePPPoESecret(name: string): Promise<boolean> {
    await this.ensureInitialized();
    const secrets = mockStorage.secrets.get(this.routerId) || [];
    const filteredSecrets = secrets.filter(s => s.name.toLowerCase() !== name.toLowerCase());
    mockStorage.secrets.set(this.routerId, filteredSecrets);

    // Remove active connection if any
    const active = mockStorage.active.get(this.routerId) || [];
    const filteredActive = active.filter(a => a.name.toLowerCase() !== name.toLowerCase());
    mockStorage.active.set(this.routerId, filteredActive);

    return true;
  }

  async getPPPoEActiveConnections(): Promise<PPPoEActive[]> {
    await this.ensureInitialized();
    const active = mockStorage.active.get(this.routerId) || [];
    
    // Simulate traffic growth
    const updatedActive = active.map(item => {
      const currentBytesIn = item.bytesIn || BigInt(0);
      const currentBytesOut = item.bytesOut || BigInt(0);
      
      // Increment by some random bytes (e.g. 50KB to 2MB per call)
      const incrementIn = BigInt(Math.floor(Math.random() * 1950000) + 50000);
      const incrementOut = BigInt(Math.floor(Math.random() * 450000) + 10000);
      
      return {
        ...item,
        bytesIn: currentBytesIn + incrementIn,
        bytesOut: currentBytesOut + incrementOut
      };
    });
    
    // Save back to mock storage so it persists between calls
    mockStorage.active.set(this.routerId, updatedActive);
    
    return updatedActive;
  }

  async removePPPoEActiveConnection(name: string): Promise<boolean> {
    await this.ensureInitialized();
    const active = mockStorage.active.get(this.routerId) || [];
    const filtered = active.filter(a => a.name.toLowerCase() !== name.toLowerCase());
    mockStorage.active.set(this.routerId, filtered);
    return true;
  }

  async getInterfaceTraffic(interfaceName: string): Promise<{ rx: number; tx: number }> {
    // Generate realistic bandwidth usage (Download/Upload bits-per-second)
    // Seeded with Date.now() and username so they fluctuate naturally but individually
    const seed = Date.now();
    const hash = interfaceName.split('').reduce((acc, char) => acc + char.charCodeAt(0), 0);
    
    // We can generate download (rx) between 1 Mbps and 30 Mbps
    // and upload (tx) between 500 Kbps and 8 Mbps
    const sinVal = Math.sin((seed + hash * 1000) / 10000);
    const cosVal = Math.cos((seed + hash * 2000) / 15000);
    
    const rx = Math.max(100000, Math.floor((15 + sinVal * 12 + Math.random() * 3) * 1000000)); // ~3-30 Mbps
    const tx = Math.max(50000, Math.floor((4 + cosVal * 3 + Math.random() * 1) * 1000000)); // ~1-8 Mbps
    
    // On a customer's own PPPoE interface the directions are reversed.
    return interfaceName.startsWith('<pppoe-') ? { rx: tx, tx: rx } : { rx, tx };
  }

  async getSyslog(limit: number = 100): Promise<SyslogEntry[]> {
    // Generate realistic simulated syslog
    const entries: SyslogEntry[] = [];
    const topics = [
      'system,info', 'system,info,account', 'pppoe,info', 
      'dhcp,warning', 'interface,warning', 'error', 'system,critical'
    ];
    
    for (let i = 0; i < limit; i++) {
      const topic = topics[Math.floor(Math.random() * topics.length)];
      entries.push({
        id: `sim-log-${Date.now()}-${i}`,
        time: new Date(Date.now() - (limit - i) * 15000).toISOString().substr(11, 8),
        topics: topic,
        message: `Simulated log message for ${topic} at line ${i}`
      });
    }
    return entries;
  }

  async createHotspotUser(user: HotspotUserInput): Promise<boolean> {
    await this.ensureInitialized();
    const users = mockStorage.hotspotUsers.get(this.routerId) || [];
    if (users.some(u => u.name.toLowerCase() === user.name.toLowerCase())) {
      return true; // as the real clients answer, see accountExists
    }
    users.push({
      id: `hotspot-user-${Date.now()}`,
      name: user.name,
      password: user.password,
      profile: user.profile,
      comment: user.comment,
      'limit-uptime': user.limitUptime,
      ...(user.limitBytesTotal ? { 'limit-bytes-total': String(user.limitBytesTotal) } : {}),
    });
    mockStorage.hotspotUsers.set(this.routerId, users);
    return true;
  }

  async deleteHotspotUser(name: string): Promise<boolean> {
    await this.ensureInitialized();
    const users = mockStorage.hotspotUsers.get(this.routerId) || [];
    const filtered = users.filter(u => u.name.toLowerCase() !== name.toLowerCase());
    mockStorage.hotspotUsers.set(this.routerId, filtered);
    return true;
  }

  async removeHotspotActiveConnection(username: string): Promise<boolean> {
    await this.ensureInitialized();
    const active = mockStorage.hotspotActive.get(this.routerId) || [];
    const filtered = active.filter(a => (a.user || '').toLowerCase() !== username.toLowerCase());
    mockStorage.hotspotActive.set(this.routerId, filtered);
    return true;
  }

  async changeSimpleQueueSpeed(_username: string, _rateLimit: string): Promise<boolean> {
    await this.ensureInitialized();
    // Simulate speed modification - returns true
    return true;
  }

  async getIpPools(): Promise<IpPool[]> {
    return [
      {
        name: 'dhcp-pool',
        ranges: '192.168.88.10-192.168.88.254',
        total: 245,
        used: 110,
        free: 135,
        utilization: 44.9,
      },
      {
        name: 'pppoe-pool',
        ranges: '10.10.10.2-10.10.10.254',
        total: 253,
        used: 76,
        free: 177,
        utilization: 30.0,
      },
      {
        name: 'hotspot-pool',
        ranges: '172.16.0.10-172.16.3.254',
        total: 1015,
        used: 914,
        free: 101,
        utilization: 90.0,
      }
    ];
  }
}


// RouterWithConnectionOptions type is defined at the top of the file

// ==========================================
// 4. MULTI-CHANNEL RESILIENT CLIENT
// ==========================================
export class MultiChannelRouterClient implements RouterClient {
  private channels: RouterClient[];
  private routerName: string;
  private reason: string | undefined;

  /**
   * Tries each channel in order. When every channel fails the call fails:
   * answering from the simulator instead would report an isolation, a new
   * PPPoE account or an online router that never reached the device.
   */
  constructor(router: Router & RouterWithConnectionOptions, channelOrder: RouterClient[], reason?: string) {
    this.routerName = router.name;
    this.channels = channelOrder;
    this.reason = reason;
  }

  private async executeWithFallback<T>(
    method: keyof RouterClient,
    args: unknown[] = []
  ): Promise<T> {
    type AnyMethod = (...a: unknown[]) => Promise<T>;
    let lastError: unknown;
    for (const channel of this.channels) {
      try {
        return await (channel[method] as unknown as AnyMethod).apply(channel, args);
      } catch (err) {
        lastError = err;
        console.warn(`⚠️ [MikroTik] Channel gagal untuk "${this.routerName}": ${errorMessage(err) || err}`);
      }
    }
    const why = this.reason ?? (lastError ? errorMessage(lastError) : 'tidak ada jalur koneksi');
    throw new RouterUnavailableError(`Router "${this.routerName}" tidak dapat dihubungi: ${why}`);
  }

  /**
   * For the calls whose clients answer `false` instead of throwing when the
   * router cannot be reached: a `false` must also move on to the next channel.
   */
  private async tryEachChannel(method: keyof RouterClient, args: unknown[]): Promise<boolean> {
    type AnyMethod = (...a: unknown[]) => Promise<boolean>;
    let answered = false;
    let lastError: unknown;
    for (const channel of this.channels) {
      try {
        if (await (channel[method] as unknown as AnyMethod).apply(channel, args)) return true;
        answered = true;
      } catch (err) {
        lastError = err;
        console.warn(`⚠️ [MikroTik] Channel gagal untuk "${this.routerName}": ${errorMessage(err) || err}`);
      }
    }
    if (answered) return false;
    const why = this.reason ?? (lastError ? errorMessage(lastError) : 'tidak ada jalur koneksi');
    throw new RouterUnavailableError(`Router "${this.routerName}" tidak dapat dihubungi: ${why}`);
  }

  async ping(): Promise<boolean> {
    for (const channel of this.channels) {
      try {
        if (await channel.ping()) return true;
      } catch {}
    }
    return false;
  }

  async getSystemResource() { return this.executeWithFallback<SystemResource>('getSystemResource'); }
  async getPPPoESecrets() { return this.executeWithFallback<PPPoESecret[]>('getPPPoESecrets'); }
  async getPPPoEActiveConnections() { return this.executeWithFallback<PPPoEActive[]>('getPPPoEActiveConnections'); }
  async getInterfaceTraffic(iface: string) { return this.executeWithFallback<{rx:number,tx:number}>('getInterfaceTraffic', [iface]); }
  async getSyslog(limit?: number) { return this.executeWithFallback<SyslogEntry[]>('getSyslog', [limit]); }

  async createPPPoESecret(secret: PPPoEInput): Promise<boolean> {
    return this.executeWithFallback<boolean>('createPPPoESecret', [secret]);
  }
  async updatePPPoESecret(name: string, fields: Partial<PPPoEInput>): Promise<boolean> {
    return this.executeWithFallback<boolean>('updatePPPoESecret', [name, fields]);
  }
  async deletePPPoESecret(name: string): Promise<boolean> {
    return this.executeWithFallback<boolean>('deletePPPoESecret', [name]);
  }
  async removePPPoEActiveConnection(name: string): Promise<boolean> {
    return this.tryEachChannel('removePPPoEActiveConnection', [name]);
  }
  async createHotspotUser(user: HotspotUserInput): Promise<boolean> {
    return this.tryEachChannel('createHotspotUser', [user]);
  }
  async deleteHotspotUser(name: string): Promise<boolean> {
    return this.tryEachChannel('deleteHotspotUser', [name]);
  }
  async removeHotspotActiveConnection(username: string): Promise<boolean> {
    return this.tryEachChannel('removeHotspotActiveConnection', [username]);
  }
  async changeSimpleQueueSpeed(username: string, rateLimit: string): Promise<boolean> {
    return this.tryEachChannel('changeSimpleQueueSpeed', [username, rateLimit]);
  }
  async getIpPools() { return this.executeWithFallback<IpPool[]>('getIpPools'); }
}


// ==========================================
// 5. HELPER KONDISI & DETEKSI LINGKUNGAN
// ==========================================
function isCloudEnvironment(): boolean {
  return (
    process.env.VERCEL === '1' ||
    process.env.NODE_ENV === 'production' ||
    !!process.env.ZEABUR ||
    !!process.env.RAILWAY_STATIC_URL
  );
}

function isPrivateIP(host: string): boolean {
  const trimmed = host.trim().toLowerCase();
  if (trimmed === 'localhost' || trimmed === '127.0.0.1') return true;
  if (trimmed.startsWith('192.168.') || trimmed.startsWith('10.')) return true;
  const match172 = trimmed.match(/^172\.(1[6-9]|2[0-9]|3[0-1])\./);
  return !!match172;
}

function buildClientFromUrl(router: Router, url: string): RouterClient {
  if (router.version === 'v6') {
    return new RouterOSv6BridgeClient({ ...router, bridgeUrl: url });
  }
  return new RouterOSv7Client(router, url);
}

function buildDirectClient(router: Router): RouterClient {
  if (router.version === 'v6') {
    return new RouterOSv6BridgeClient(router);
  }
  return new RouterOSv7Client(router);
}

// ==========================================
// 6. FACTORY CLIENT UTAMA
// ==========================================
export function getRouterClient(router: Router): RouterClient {
  const r = router as Router & RouterWithConnectionOptions;
  const decryptedRouter = { ...r, password: decrypt(r.password) };
  const mode = decryptedRouter.connectionMode || 'auto';

  if (mode === 'simulation' || process.env.MIKROTIK_SIMULATION === 'true') {
    return new RouterSimulationClient(decryptedRouter);
  }

  const localUrl = `${decryptedRouter.port === 443 ? 'https' : 'http'}://${decryptedRouter.host}:${decryptedRouter.port}`;
  const publicUrl = decryptedRouter.publicHost
    ? `${(decryptedRouter.publicPort || decryptedRouter.port) === 443 ? 'https' : 'http'}://${decryptedRouter.publicHost}:${decryptedRouter.publicPort || decryptedRouter.port}`
    : null;
  const vpnUrl = decryptedRouter.vpnHost
    ? `${(decryptedRouter.vpnPort || decryptedRouter.port) === 443 ? 'https' : 'http'}://${decryptedRouter.vpnHost}:${decryptedRouter.vpnPort || decryptedRouter.port}`
    : null;
  const tunnelUrl = decryptedRouter.tunnelUrl || null;

  if (mode === 'tunnel-api' || mode === 'api') {
    const apiHost = (mode === 'tunnel-api' && decryptedRouter.vpnHost)
      ? decryptedRouter.vpnHost
      : decryptedRouter.host;
    const apiPort = (mode === 'tunnel-api' && decryptedRouter.vpnPort)
      ? decryptedRouter.vpnPort
      : decryptedRouter.port;

    return new RouterOSApiNativeClient({
      host:     apiHost,
      port:     apiPort,
      username: decryptedRouter.username,
      password: decryptedRouter.password,
    });
  }

  if (mode === 'local') {
    return new MultiChannelRouterClient(decryptedRouter, [
      buildClientFromUrl(decryptedRouter, localUrl)
    ]);
  }
  if (mode === 'public') {
    if (!publicUrl) {
      return new MultiChannelRouterClient(decryptedRouter, [], `mode 'public' dipilih tetapi host publik belum diisi`);
    }
    return new MultiChannelRouterClient(decryptedRouter, [
      buildClientFromUrl(decryptedRouter, publicUrl)
    ]);
  }
  if (mode === 'vpn') {
    if (!vpnUrl) {
      return new MultiChannelRouterClient(decryptedRouter, [], `mode 'vpn' dipilih tetapi host VPN belum diisi`);
    }
    return new MultiChannelRouterClient(decryptedRouter, [
      buildClientFromUrl(decryptedRouter, vpnUrl)
    ]);
  }
  if (mode === 'tunnel') {
    if (!tunnelUrl) {
      return new MultiChannelRouterClient(decryptedRouter, [], `mode 'tunnel' dipilih tetapi tunnel URL belum diisi`);
    }
    return new MultiChannelRouterClient(decryptedRouter, [
      buildClientFromUrl(decryptedRouter, tunnelUrl)
    ]);
  }

  const isCloud = isCloudEnvironment();
  const isLocalIpPrivate = isPrivateIP(decryptedRouter.host);

  const channels: RouterClient[] = [];

  if (isCloud) {
    if (tunnelUrl)  channels.push(buildClientFromUrl(decryptedRouter, tunnelUrl));
    if (publicUrl)  channels.push(buildClientFromUrl(decryptedRouter, publicUrl));
    if (vpnUrl)     channels.push(buildClientFromUrl(decryptedRouter, vpnUrl));
    if (!isLocalIpPrivate) channels.push(buildDirectClient(decryptedRouter));
  } else {
    channels.push(buildDirectClient(decryptedRouter));
    if (tunnelUrl) channels.push(buildClientFromUrl(decryptedRouter, tunnelUrl));
    if (publicUrl) channels.push(buildClientFromUrl(decryptedRouter, publicUrl));
    if (vpnUrl)    channels.push(buildClientFromUrl(decryptedRouter, vpnUrl));
  }

  if (channels.length === 0) {
    return new MultiChannelRouterClient(decryptedRouter, [],
      'tidak ada jalur yang dapat dipakai dari server ini (alamat router privat; isi host publik, VPN, atau tunnel)');
  }

  return new MultiChannelRouterClient(decryptedRouter, channels);
}
