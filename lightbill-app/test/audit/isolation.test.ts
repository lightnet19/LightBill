/**
 * One ISP must never read or change the data of another. Every route, with
 * every action it knows, is called by ISP "b" with the ids of ISP "a": in the
 * URL, in the body, in the query. A new route takes part by itself.
 */
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import fs from 'fs';
import os from 'os';
import path from 'path';

vi.mock('@/lib/olt/OltClientFactory', () => ({
  getOltClient: () => ({
    connect: async () => {}, disconnect: async () => {}, registerOnt: async () => ({ onuId: 5 }), deleteOnt: async () => {}, rebootOnt: async () => {},
    getOntStatus: async () => ({ status: 'online', rxPower: -20, txPower: 2 }), getUnregisteredOnts: async () => [], testConnection: async () => ({ success: true }), getSystemInfo: async () => ({}),
  }),
}));
vi.mock('@/lib/email-engine', () => ({ sendEmail: vi.fn(async () => true) }));
vi.mock('@/lib/ocr', async (original) => ({ ...(await original<object>()), performOcr: async () => ({ text: '', amount: null }) }));

import { call } from '../helpers/request';
import { signToken } from '@/lib/jwt';
import { signClientToken } from '@/lib/auth-client';
import { listHandlers, plausible, urlFor, type Handler } from './handlers';
import { clearLimits, dump, idOf, photoKey, resetWorld, restoreOriginal, setStaffRole } from './world';

// Cron jobs serve every ISP; public pages answer whoever knows the address of the ISP or the invoice.
const handlers = listHandlers().filter((h) => ['staff', 'staffAnyOf', 'anyStaff', 'reseller', 'client'].includes(h.kind));

const photos = fs.mkdtempSync(path.join(os.tmpdir(), 'lb-audit-'));
beforeAll(() => {
  vi.stubEnv('TICKET_PHOTO_DIR', photos);
  for (const side of ['a', 'b'] as const) {
    const file = path.join(photos, photoKey(side));
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, `rahasia-${side}-photo`);
  }
  vi.stubGlobal('fetch', async () => new Response('{}', { status: 200, headers: { 'content-type': 'application/json' } }));
  for (const m of ['log', 'warn', 'error'] as const) vi.spyOn(console, m).mockImplementation(() => {});
});
afterAll(() => { restoreOriginal(); vi.unstubAllGlobals(); vi.unstubAllEnvs(); vi.restoreAllMocks(); fs.rmSync(photos, { recursive: true, force: true }); });

async function tokenFor(h: Handler, side: 'a' | 'b') {
  if (h.kind === 'client') return signClientToken(idOf('Customer', side), idOf('Tenant', side));
  return signToken({ id: idOf('Staff', side), username: 'x', role: h.kind === 'reseller' ? 'reseller' : 'owner', tenantId: idOf('Tenant', side), type: 'staff' }, '1h');
}

/** `caller` uses the handler with the ids of `ids`; the ids in the URL can be of another ISP. */
async function run(h: Handler, caller: 'a' | 'b', ids: 'a' | 'b', urlSide: 'a' | 'b', action?: string, idTable?: string) {
  resetWorld();
  clearLimits();
  if (h.kind === 'reseller') setStaffRole('reseller');
  const mod = await import(/* @vite-ignore */ h.file);
  const { url, params } = urlFor(h.route, urlSide);
  const query = new URLSearchParams(h.query.map((f) => [f, String(plausible(f, h, ids, idTable))]));
  const body = { ...Object.fromEntries(h.fields.map((f) => [f, plausible(f, h, ids, idTable)])), ...(action ? { action } : {}) };
  const before = dump();
  // An exception is no leak; only what comes back and what changed counts.
  const res = await call(mod[h.method], `${url}?${query}`, { method: h.method, params, ...(h.method === 'GET' ? {} : { body }), token: await tokenFor(h, caller) })
    .catch(() => ({ status: 500, text: '' }));
  return { res, before, after: dump() };
}

const variants = (h: Handler) => {
  const actions = h.options.action?.length ? [...new Set(h.options.action)] : [undefined];
  const tables = [...h.fields, ...h.query].includes('id') ? h.tables : [undefined];
  return actions.flatMap((action) => tables.map((table) => ({ action, table })));
};

describe('isolation between ISPs', () => {
  it.each(handlers.map((h) => [`${h.method} ${h.route}`, h] as const))('%s', async (_, h) => {
    const problems: string[] = [];
    for (const { action, table } of variants(h)) for (const urlSide of ['a', 'b'] as const) {
      const { res, before, after } = await run(h, 'b', 'a', urlSide, action, table);
      const where = `[${action ?? '-'}] id=${table ?? '-'} url=${urlSide} -> ${res.status}`;
      const leaked = res.text.match(/rahasia-a-[\w-]+/g);
      if (leaked) problems.push(`${where} shows ${[...new Set(leaked)].slice(0, 5)}`);
      for (const t of Object.keys(before)) {
        const now = new Map(after[t].map((r) => [r.id, JSON.stringify(r)]));
        for (const row of before[t]) if (String(row.id).startsWith('aud-a-') && now.get(row.id) !== JSON.stringify(row)) problems.push(`${where} changes ${t}`);
        for (const row of after[t]) if (!String(row.id).startsWith('aud-a-') && JSON.stringify(row).includes('aud-a-')) problems.push(`${where} links own ${t} to the other ISP`);
      }
    }
    expect([...new Set(problems)]).toEqual([]);
  }, 60_000);

  // Refusing everything would pass the test above: most calls with one's own ids must get through.
  it('reaches the handlers: most calls with own ids are accepted', async () => {
    const refused: string[] = [];
    let total = 0;
    for (const h of handlers) {
      const results = [];
      for (const { action, table } of variants(h)) results.push((await run(h, 'a', 'a', 'a', action, table)).res);
      total++;
      if (!results.some((r) => r.status < 400)) refused.push(`${h.method} ${h.route} ${results[0].status} ${results[0].text.slice(0, 120)}`);
    }
    if (process.env.AUDIT_VERBOSE) process.stdout.write(refused.join('\n') + `\n${refused.length}/${total}\n`);
    expect(refused.length / total).toBeLessThan(0.2);
  }, 120_000);
});
