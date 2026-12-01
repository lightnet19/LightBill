import { describe, it, expect, beforeAll } from 'vitest';
import prisma from '@/lib/prisma';
import { call } from '../helpers/request';
import { staffToken } from '../helpers/auth';
import { FX } from '../setup/fixtures';
import * as syncIsolir from '@/app/api/routers/[id]/sync-isolir/route';
import * as sessionWebhook from '@/app/api/routers/[id]/webhook/session/route';
import * as setupGuide from '@/app/api/settings/setup-guide/[routerId]/route';

const TOKEN = 'sync-token-test';

beforeAll(async () => {
  await prisma.customer.create({
    data: {
      tenantId: FX.tenantId, routerId: FX.routerId, packageId: FX.packageId, status: 'isolir',
      name: 'Evil"\n/system reset-configuration no-defaults=yes\n:put "',
      ipAddress: '10.20.0.5',
    },
  });
  await prisma.customer.create({
    data: {
      tenantId: FX.tenantId, routerId: FX.routerId, packageId: FX.packageId, status: 'isolir',
      name: 'Bad IP', ipAddress: '10.0.0.1 list=x\n/user add name=x',
    },
  });
});

const getScript = (query: string, token: string | null = TOKEN) =>
  call(syncIsolir.GET, `/api/routers/${FX.routerId}/sync-isolir?${query}${token ? `&token=${token}` : ''}`, { params: { id: FX.routerId } });

describe('SEC-C10 sync-isolir RouterOS script', () => {
  it('requires the router token', async () => {
    expect((await getScript('', null)).status).toBe(401);
    expect((await getScript('', 'wrong-token')).status).toBe(401);
  });

  it('never lets customer data start a new command', async () => {
    const r = await getScript('');
    expect(r.status).toBe(200);
    const lines = r.text.split('\n').filter((l) => l && !l.startsWith('#'));
    // Every executable line is one of the two commands this script may emit.
    for (const line of lines) {
      expect(line).toMatch(/^\/ip firewall address-list (remove|add) /);
    }
    expect(r.text).not.toContain('/user add');
    expect(r.text).toContain('address=10.20.0.5 list="LNB-ISOLIR" comment="LNB-DHCP-SYNC - Evilsystem reset-configuration no-defaultsyesput"');
  });

  it('removes previously synced entries by comment prefix', async () => {
    const r = await getScript('');
    expect(r.text).toContain('remove [find list="LNB-ISOLIR" comment~"^LNB-DHCP-SYNC"]');
  });

  it('rejects unsafe address-list names', async () => {
    expect((await getScript('list=x"]%0A/user%20add%20name=x')).status).toBe(400);
  });
});

describe('P3-3 router session webhook', () => {
  const post = (body: Record<string, string>, token: string | null = TOKEN) =>
    call(sessionWebhook.POST, `/api/routers/${FX.routerId}/webhook/session${token ? `?token=${token}` : ''}`, {
      params: { id: FX.routerId }, body,
    });

  it('requires the router token', async () => {
    expect((await post({ action: 'up', username: FX.customerPppoe }, null)).status).toBe(401);
    expect((await post({ action: 'up', username: FX.customerPppoe }, 'nope')).status).toBe(401);
  });
  it('rejects invalid actions', async () => {
    expect((await post({ action: 'drop table', username: FX.customerPppoe })).status).toBe(400);
  });
  it('records a session and drops malformed ip/mac values', async () => {
    const r = await post({ action: 'up', username: FX.customerPppoe, ip: '1.2.3.4; rm', mac: 'zz' });
    expect(r.status).toBe(200);
    expect(r.json.data.ipAddress).not.toBe('1.2.3.4; rm');
  });
});

describe('Setup guide script parameters', () => {
  it('rejects values that would inject into generated scripts', async () => {
    const admin = await staffToken('admin');
    const get = (q: string) => call(setupGuide.GET, `/api/settings/setup-guide/${FX.routerId}?${q}`, { params: { routerId: FX.routerId }, token: admin });
    expect((await get('isolirList=a"%20b')).status).toBe(400);
    expect((await get('proxyPort=8080;/user')).status).toBe(400);
    expect((await get('lnbHost=http://x"%20/user%20add')).status).toBe(400);
    const ok = await get('lnbHost=https://billing.example.net');
    expect(ok.status).toBe(200);
    expect(ok.json.scripts.map((s: { id: string }) => s.id)).toContain('pppoe_session_webhook');
  });
});
